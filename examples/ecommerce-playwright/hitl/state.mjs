// The approval state of the suite: what a human approved (hitl/approvals.json), what the
// reviewer agent said (hitl/reviews.json), and what changed since.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestOf, meaningDiff, sha256 } from './manifest.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONFIG = JSON.parse(fs.readFileSync(path.join(ROOT, 'hitl', 'config.json'), 'utf8'));
export const APPROVALS_FILE = 'hitl/approvals.json';
export const REVIEWS_FILE = 'hitl/reviews.json';

export const abs = (relPath) => path.join(ROOT, relPath);
export const rel = (absPath) => path.relative(ROOT, path.resolve(ROOT, absPath)).split(path.sep).join('/');
export const fileSha = (relPath) => sha256(fs.readFileSync(abs(relPath)));
const under = (relPath, dir) => relPath === dir || relPath.startsWith(`${dir}/`);

function walk(dir, keep) {
  const out = [];
  const visit = (d) => {
    if (!fs.existsSync(abs(d))) return;
    for (const entry of fs.readdirSync(abs(d), { withFileTypes: true })) {
      const r = `${d}/${entry.name}`;
      if (entry.isDirectory()) visit(r);
      else if (keep(r)) out.push(r);
    }
  };
  visit(dir);
  return out.sort();
}

export const isPlan = (r) => under(r, CONFIG.plansDir) && r.endsWith('.md') && !r.endsWith('/README.md');
export const isBaseline = (r) => under(r, CONFIG.snapshotsDir) && r.endsWith('.png');
export const isData = (r) => CONFIG.dataFiles.includes(r);
// The suite's own configuration: which tests run where, and the gate's settings.
export const isConfig = (r) => (CONFIG.configFiles ?? []).includes(r);
export const isTestSource = (r) => under(r, CONFIG.testsDir) && r.endsWith('.ts') && !isData(r) && !under(r, CONFIG.snapshotsDir);
export const needsPlan = (r) => /\.(spec|setup)\.ts$/.test(r) && !CONFIG.seedFiles.includes(r);
export const planOf = (source) => source.match(/^\s*\/\/\s*spec:\s*(\S+)/m)?.[1] ?? null;

export function listFiles() {
  return {
    plans: walk(CONFIG.plansDir, isPlan),
    data: CONFIG.dataFiles.filter((f) => fs.existsSync(abs(f))),
    config: (CONFIG.configFiles ?? []).filter((f) => fs.existsSync(abs(f))),
    tests: walk(CONFIG.testsDir, isTestSource),
    baselines: walk(CONFIG.snapshotsDir, isBaseline),
  };
}

const EMPTY = () => ({ version: 1, plans: {}, data: {}, config: {}, tests: {}, baselines: {}, history: [] });

export function loadApprovals() {
  if (!fs.existsSync(abs(APPROVALS_FILE))) return EMPTY();
  const a = JSON.parse(fs.readFileSync(abs(APPROVALS_FILE), 'utf8'));
  a.config ??= {};
  for (const k of ['plans', 'data', 'config', 'tests', 'baselines']) if (typeof a[k] !== 'object' || a[k] === null) throw new Error(`${APPROVALS_FILE}: "${k}" is missing or not an object`);
  if (!Array.isArray(a.history)) throw new Error(`${APPROVALS_FILE}: "history" is missing`);
  return a;
}

export function loadReviews() {
  return fs.existsSync(abs(REVIEWS_FILE)) ? JSON.parse(fs.readFileSync(abs(REVIEWS_FILE), 'utf8')) : {};
}

// Sorted keys and a rename into place: clean diffs, and never a half-written record.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
export function writeJson(relPath, data, { sort = true } = {}) {
  const target = abs(relPath);
  const tmp = `${target}.${process.pid}.partial`;
  fs.writeFileSync(tmp, `${JSON.stringify(sort ? sorted(data) : data, null, 2)}\n`);
  fs.renameSync(tmp, target);
}

/**
 * Everything that waits for a human, plus changes that need no approval but are worth a look.
 * pending: [{ kind: 'plan'|'data'|'config'|'tests'|'baseline', file, what, details?, review? }]
 * info:    [{ file, what }]   steps or locators changed in an approved test (allowed)
 * problems:[{ file, what }]   things approval cannot fix (a spec without its plan)
 */
export function status() {
  const files = listFiles();
  const ap = loadApprovals();
  const reviews = loadReviews();
  const pending = [];
  const info = [];
  const problems = [];

  const byHash = (kind, list, approved) => {
    for (const f of list) {
      if (!approved[f]) pending.push({ kind, file: f, what: 'new, never approved' });
      else if (approved[f].sha256 !== fileSha(f)) pending.push({ kind, file: f, what: 'changed since approval' });
    }
    for (const f of Object.keys(approved)) if (!list.includes(f)) pending.push({ kind, file: f, what: 'approved, now removed' });
  };
  byHash('plan', files.plans, ap.plans);
  byHash('data', files.data, ap.data);
  byHash('config', files.config, ap.config);
  byHash('baseline', files.baselines, ap.baselines);

  for (const f of files.tests) {
    const source = fs.readFileSync(abs(f), 'utf8');
    if (needsPlan(f)) {
      const plan = planOf(source);
      if (!plan) problems.push({ file: f, what: 'no "// spec: specs/<plan>.md" line; every test traces to an approved plan' });
      else if (!fs.existsSync(abs(plan))) problems.push({ file: f, what: `its plan ${plan} does not exist` });
    }
    const now = manifestOf(source, f).buckets;
    const then = ap.tests[f]?.buckets;
    if (!then) {
      pending.push({ kind: 'tests', file: f, what: 'new, never approved', details: Object.entries(now).flatMap(([k, b]) => (b.meaning.length ? [`${k}`, ...b.meaning.map((l) => `  + ${l}`)] : [])) });
      continue;
    }
    const details = [];
    for (const [k, b] of Object.entries(now)) {
      if (!then[k]) details.push(`added: ${k}`, ...b.meaning.map((l) => `  + ${l}`));
      else if (then[k].meaningHash !== b.meaningHash) details.push(`changed: ${k}`, ...meaningDiff(then[k].meaning, b.meaning).map((l) => `  ${l}`));
      else if (then[k].bodyHash !== b.bodyHash) info.push({ file: f, what: `steps or locators changed in "${k}"` });
    }
    for (const k of Object.keys(then)) if (!now[k]) details.push(`removed: ${k}`, ...then[k].meaning.map((l) => `  - ${l}`));
    if (details.length) pending.push({ kind: 'tests', file: f, what: 'what it checks changed', details });
  }
  for (const f of Object.keys(ap.tests)) if (!files.tests.includes(f)) pending.push({ kind: 'tests', file: f, what: 'approved, now removed' });

  if (CONFIG.requireReview) {
    for (const p of pending) {
      if (p.kind !== 'tests' || !fs.existsSync(abs(p.file))) continue;
      const r = reviews[p.file];
      p.review = !r ? 'missing' : r.sha256 !== fileSha(p.file) ? 'stale' : r.verdict;
    }
  }
  return { pending, info, problems, files, approvals: ap, reviews };
}
