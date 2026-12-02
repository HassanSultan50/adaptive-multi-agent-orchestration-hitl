#!/usr/bin/env node
// The approval gate for this suite. A human approves every test plan, every change to what a
// test checks (assertions, expected values, inputs, skips), the test data, and every screenshot
// baseline. Agents may write and heal tests; they cannot approve.
//
//   npm run hitl                       what waits for approval, and why
//   npm run hitl -- check              exit 1 if anything is unapproved (CI runs this)
//   npm run hitl -- diff [file]        the meaning changes in detail
//   npm run hitl -- approve [files] [--only plan|tests|data|config|baseline]
//                                      at a terminal: shows everything, you type the phrase
//   npm run hitl -- approve [files] --from-chat "<the human's own words>"
//                                      a Claude Code session enters a human's approval given in
//                                      chat; the record says so; refused in CI and scheduled runs
//   npm run hitl -- review <file> --verdict pass|revise [--notes "..."]
//                                      the reviewer agent records its verdict on the file as it is now
import fs from 'node:fs';
import readline from 'node:readline/promises';
import { lintFiles } from './lint.mjs';
import { manifestOf } from './manifest.mjs';
import { APPROVALS_FILE, CONFIG, REVIEWS_FILE, abs, fileSha, loadReviews, planOf, status, writeJson } from './state.mjs';

const args = process.argv.slice(2);
const cmd = args[0] && !args[0].startsWith('--') ? args.shift() : 'status';
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, v === undefined || v.startsWith('--') ? 1 : 2);
  return v === undefined || v.startsWith('--') ? '' : v;
};
const LABEL = { plan: 'Plans', tests: 'Tests', data: 'Test data', config: 'Configuration', baseline: 'Screenshot baselines' };

function printStatus(st, { details = false } = {}) {
  if (!st.pending.length && !st.problems.length) console.log('Everything is approved.');
  for (const kind of ['plan', 'tests', 'data', 'config', 'baseline']) {
    const items = st.pending.filter((p) => p.kind === kind);
    if (!items.length) continue;
    console.log(`\n${LABEL[kind]} waiting for approval:`);
    for (const p of items) {
      const review = p.review && p.review !== 'pass' ? `  [review: ${p.review}]` : '';
      console.log(`  ${p.file}: ${p.what}${review}`);
      if (details && p.details) for (const d of p.details) console.log(`      ${d}`);
    }
  }
  if (st.problems.length) {
    console.log('\nProblems an approval cannot fix:');
    for (const p of st.problems) console.log(`  ${p.file}: ${p.what}`);
  }
  if (st.info.length) {
    console.log('\nChanged since approval without changing what they check (no approval needed; worth a look):');
    for (const i of st.info) console.log(`  ${i.file}: ${i.what}`);
  }
}

async function approve() {
  const only = flag('--only');
  const words = flag('--from-chat');
  const skipReview = flag('--skip-review');
  const files = args.filter((a) => !a.startsWith('--'));
  if (process.env.CI || process.env.HITL_SCHEDULED_RUN) {
    console.error('REFUSED: approvals are a human\'s, never a CI job\'s or a scheduled run\'s.');
    return 2;
  }
  const tty = process.stdin.isTTY && process.stdout.isTTY;
  if (words === undefined && !tty) {
    console.error('REFUSED: approving needs a human at a terminal (npm run hitl -- approve), or the human\'s own words in chat entered with --from-chat "<their words>".');
    return 3;
  }
  if (words !== undefined && !words.trim()) {
    console.error('REFUSED: --from-chat needs the human\'s own words, quoted.');
    return 2;
  }
  const st = status();
  let items = st.pending.filter((p) => (!only || p.kind === only) && (!files.length || files.includes(p.file)));
  // Files whose steps or locators changed are re-recorded with any approval of their kind.
  const refresh = [...new Set(st.info.map((i) => i.file))].filter((f) => (!only || only === 'tests') && (!files.length || files.includes(f)));
  if (!items.length && !refresh.length) {
    console.log('Nothing to approve.');
    return 0;
  }
  const refusals = [];
  const tests = items.filter((p) => p.kind === 'tests' && fs.existsSync(abs(p.file)));
  for (const p of st.problems) if (tests.some((t) => t.file === p.file)) refusals.push(`${p.file}: ${p.what}`);
  const lintErrors = lintFiles([...tests.map((t) => t.file), ...items.filter((p) => p.kind === 'data').map((p) => p.file)]).filter((f) => f.severity === 'error');
  for (const f of lintErrors) refusals.push(`${f.file}:${f.line} lint ${f.rule}: ${f.message}`);
  if (CONFIG.requireReview && skipReview === undefined) {
    for (const t of tests) if (t.review !== 'pass') refusals.push(`${t.file}: reviewer verdict is ${t.review} (the test-reviewer agent records it; or approve with --skip-review "<reason>")`);
  }
  const approvedPlans = st.approvals.plans;
  for (const t of tests) {
    const plan = planOf(fs.readFileSync(abs(t.file), 'utf8'));
    if (!plan) continue;
    const planPending = st.pending.some((p) => p.kind === 'plan' && p.file === plan);
    const planIncluded = items.some((p) => p.kind === 'plan' && p.file === plan);
    if ((planPending || !approvedPlans[plan]) && !planIncluded) refusals.push(`${t.file}: its plan ${plan} is not approved; approve the plan first or together`);
  }
  if (refusals.length) {
    console.error('REFUSED: fix these first:');
    for (const r of refusals) console.error(`  - ${r}`);
    return 1;
  }

  printStatus({ ...st, pending: items, problems: [], info: st.info.filter((i) => refresh.includes(i.file)) }, { details: true });
  if (skipReview !== undefined) console.log(`\nReview skipped by the human: ${skipReview || '(no reason given)'}`);
  const n = items.length + refresh.length;
  const phrase = `approve ${n}`;
  if (words === undefined) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const typed = (await rl.question(`\nType "${phrase}" to approve these ${n} item(s), anything else to stop: `)).trim();
    rl.close();
    if (typed !== phrase) {
      console.log('Stopped. Nothing was approved.');
      return 4;
    }
  }

  const ap = st.approvals;
  const id = `A${ap.history.length + 1}`;
  const at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  for (const p of items) {
    const exists = fs.existsSync(abs(p.file));
    const table = { plan: ap.plans, data: ap.data, config: ap.config, baseline: ap.baselines, tests: ap.tests }[p.kind];
    if (!exists) delete table[p.file];
    else if (p.kind === 'tests') table[p.file] = { approval: id, buckets: manifestOf(fs.readFileSync(abs(p.file), 'utf8'), p.file).buckets };
    else table[p.file] = { approval: id, sha256: fileSha(p.file) };
  }
  for (const f of refresh) ap.tests[f] = { approval: id, buckets: manifestOf(fs.readFileSync(abs(f), 'utf8'), f).buckets };
  ap.history.push({
    id,
    at,
    by: 'human',
    confirmation: words === undefined ? 'typed at a terminal' : 'in chat',
    entered_by: words === undefined ? 'human' : 'agent',
    ...(words === undefined ? {} : { words: words.trim() }),
    ...(skipReview === undefined ? {} : { review_skipped: skipReview || '(no reason given)' }),
    items: [...items.map((p) => `${p.kind}: ${p.file} (${p.what})`), ...refresh.map((f) => `tests: ${f} (steps or locators only)`)],
  });
  writeJson(APPROVALS_FILE, ap);
  console.log(`\nApproved ${n} item(s) as ${id}.`);
  return 0;
}

function review() {
  const verdict = flag('--verdict');
  const notes = flag('--notes') ?? '';
  const file = args.find((a) => !a.startsWith('--'));
  if (!file || !fs.existsSync(abs(file)) || !['pass', 'revise'].includes(verdict)) {
    console.error('usage: npm run hitl -- review <tests/file.spec.ts> --verdict pass|revise [--notes "..."]');
    return 2;
  }
  const reviews = loadReviews();
  const sha = fileSha(file);
  const cycle = status().approvals.tests[file]?.approval ?? 'never approved';
  const prev = reviews[file];
  const rounds = prev && prev.cycle === cycle ? prev.rounds : 0;
  if (prev && prev.cycle === cycle && prev.sha256 === sha) {
    reviews[file] = { ...prev, verdict, notes, at: new Date().toISOString() };
  } else {
    if (rounds >= CONFIG.maxReviewRounds) {
      console.error(`REFUSED: ${file} already had ${rounds} review rounds since its last approval. A human decides now: approve with --skip-review "<reason>", or rewrite it with them.`);
      return 1;
    }
    reviews[file] = { verdict, notes, sha256: sha, rounds: rounds + 1, cycle, at: new Date().toISOString() };
  }
  writeJson(REVIEWS_FILE, reviews);
  console.log(`Recorded review round ${reviews[file].rounds} for ${file}: ${verdict}`);
  return 0;
}

async function main() {
  switch (cmd) {
    case 'status': {
      printStatus(status(), { details: args.includes('--details') });
      return 0;
    }
    case 'diff': {
      const st = status();
      const file = args.find((a) => !a.startsWith('--'));
      printStatus({ ...st, pending: st.pending.filter((p) => !file || p.file === file) }, { details: true });
      return 0;
    }
    case 'check': {
      const st = status();
      if (!st.pending.length && !st.problems.length) {
        console.log(`hitl check: everything is approved (${Object.keys(st.approvals.tests).length} test files, ${Object.keys(st.approvals.plans).length} plans, ${Object.keys(st.approvals.baselines).length} baselines).`);
        return 0;
      }
      console.log('hitl check: FAILED. These need a human\'s approval (npm run hitl -- approve):');
      printStatus(st, { details: true });
      return 1;
    }
    case 'approve':
      return approve();
    case 'review':
      return review();
    default:
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
      return cmd === 'help' ? 0 : 2;
  }
}

process.exit(await main());
