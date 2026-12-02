#!/usr/bin/env node
// PreToolUse hook for Write, Edit, MultiEdit and Playwright's generator_write_test and
// planner_save_plan tools. Agents may write new tests and heal old ones (locators, waits,
// steps). They may not change what an approved test checks, touch approved plans, test data
// or screenshot baselines, or write the approval records. Exit 2 blocks the call and tells
// the agent why.
import fs from 'node:fs';
import path from 'node:path';

const block = (message) => {
  process.stderr.write(`BLOCKED by the approval gate: ${message}\n`);
  process.exit(2);
};
// A guard that cannot do its job fails closed: any unexpected error blocks the call.
process.on('uncaughtException', (e) => block(`the gate could not check this call (${e.message}); fix the cause or ask the human.`));
process.on('unhandledRejection', (e) => block(`the gate could not check this call (${e?.message ?? e}); fix the cause or ask the human.`));

const state = await import(new URL('../../hitl/state.mjs', import.meta.url));
const manifest = await import(new URL('../../hitl/manifest.mjs', import.meta.url));

const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
const tool = input.tool_name ?? '';
const ti = input.tool_input ?? {};

const target = tool.startsWith('mcp__') ? ti.fileName : ti.file_path;
if (!target) process.exit(0);
// Playwright's tools take paths relative to this suite's folder; file tools give absolute paths.
const base = tool.startsWith('mcp__') ? state.ROOT : input.cwd || process.env.CLAUDE_PROJECT_DIR || state.ROOT;
const file = path.resolve(base, target);
const r = state.rel(file);
if (r.startsWith('..')) process.exit(0);

if (r === state.APPROVALS_FILE || r === state.REVIEWS_FILE) {
  block(`${r} is written only by "npm run hitl": approvals by a human, reviews by the reviewer's review command.`);
}
if (r.startsWith(`${state.CONFIG.snapshotsDir}/`)) {
  block('screenshot baselines come only from a human: they run npm run baselines:update, look at the images and approve them.');
}
const ap = state.loadApprovals();
if (state.isPlan(r) && ap.plans[r]) {
  block(`${r} is an approved plan. Save the change as a new plan file (for example ${r.replace(/\.md$/, '-v2.md')}) and ask the human to approve it.`);
}
if (tool.endsWith('planner_save_plan')) process.exit(0);
if (state.isData(r) && ap.data[r]) {
  block(`${r} is approved test data, and changed data can hide a bug. Describe the change and why in hitl/findings.md and let the human make it.`);
}
if (state.isConfig(r) && ap.config[r]) {
  const what = /^(hitl\/|\.claude\/)/.test(r) ? 'part of the approval gate itself' : "the suite's approved configuration (which tests run, and where)";
  block(`${r} is ${what}. Describe the change you need in hitl/findings.md; the human edits it and approves it.`);
}
if (!state.isTestSource(r)) process.exit(0);

const apply = (text, e) => {
  if (typeof e.old_string !== 'string') return text;
  if (e.replace_all) return text.split(e.old_string).join(e.new_string ?? '');
  const i = text.indexOf(e.old_string);
  return i < 0 ? text : text.slice(0, i) + (e.new_string ?? '') + text.slice(i + e.old_string.length);
};
const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const proposed = tool === 'Write' ? ti.content ?? ''
  : tool.endsWith('generator_write_test') ? ti.code ?? ''
  : tool === 'Edit' ? apply(current, ti)
  : tool === 'MultiEdit' ? (ti.edits ?? []).reduce(apply, current)
  : null;
if (proposed === null) process.exit(0);
if (!manifest.typescriptAvailable()) block('the typescript package is missing, so test files cannot be checked: run npm install.');

if (state.needsPlan(r)) {
  const plan = state.planOf(proposed);
  if (!plan) block(`${r} must start with "// spec: specs/<plan>.md", naming the approved plan it implements.`);
  const planOk = ap.plans[plan] && fs.existsSync(state.abs(plan)) && ap.plans[plan].sha256 === state.fileSha(plan);
  if (!planOk) block(`${r} implements ${plan}, which is not approved as it stands. The plan comes first: the human approves it, then tests are generated from it.`);
}

const approved = ap.tests[r]?.buckets;
if (!approved) process.exit(0); // never approved: everything in it waits for the human anyway

let before;
let after;
try {
  before = current ? manifest.manifestOf(current, r).buckets : {};
  after = manifest.manifestOf(proposed, r).buckets;
} catch (e) {
  block(`could not read the new content of ${r}: ${e.message}`);
}
const changes = [];
for (const key of Object.keys(approved)) {
  if (before[key]?.meaningHash === after[key]?.meaningHash) continue; // this edit leaves it alone
  changes.push(after[key]
    ? `"${key}": ${manifest.meaningDiff(before[key]?.meaning ?? approved[key].meaning, after[key].meaning).join('  ')}`
    : `"${key}" would be removed or renamed`);
}
if (changes.length) {
  block(`this edit changes what approved tests check, and only a human may approve that:\n  - ${changes.join('\n  - ')}\n`
    + 'Fix locators, waits or steps instead. If the shop really behaves differently now, or looks broken, do not change '
    + 'the assertion and do not skip the test: write what you found to hitl/findings.md and tell the human.');
}
process.exit(0);
