#!/usr/bin/env node
// The review packet: one short page next to the HTML report that says what the run found and
// what waits for a human. Writes playwright-report/review-packet.md and prints it, so CI can
// append it to the job summary:  node hitl/packet.mjs >> "$GITHUB_STEP_SUMMARY"
import fs from 'node:fs';
import path from 'node:path';
import { lintFiles } from './lint.mjs';
import { abs, status } from './state.mjs';

const plain = (s) => String(s ?? '').replace(/\u001b\[[0-9;]*m/g, '');
const out = [];
const line = (s = '') => out.push(s);

function results() {
  const file = abs('test-results/results.json');
  if (!fs.existsSync(file)) return null;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = [];
  const walk = (suites, titles) => {
    for (const s of suites ?? []) {
      const here = s.title && !/\.(ts|js)$/.test(s.title) ? [...titles, s.title] : titles;
      for (const spec of s.specs ?? []) {
        for (const t of spec.tests ?? []) {
          rows.push({ where: `${spec.file}:${spec.line}`, title: [...here, spec.title].join(' › '), project: t.projectName, status: t.status, results: t.results ?? [], annotations: t.annotations ?? [] });
        }
      }
      walk(s.suites, here);
    }
  };
  walk(data.suites, []);
  return { rows, stats: data.stats ?? {} };
}

const run = results();
const st = status();
const lint = lintFiles();
const reviews = st.reviews;

line(`# Review packet, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`);
line();
if (run) {
  const count = (s) => run.rows.filter((r) => r.status === s).length;
  const projects = [...new Set(run.rows.map((r) => r.project))];
  line(`**Run:** ${count('expected')} passed, ${count('unexpected')} failed, ${count('flaky')} flaky, ${count('skipped')} skipped, in ${projects.length} projects (${projects.join(', ')}). Full report: \`npx playwright show-report\`.`);
} else {
  line('**Run:** no results yet (test-results/results.json is missing; run `npx playwright test`).');
}
line(`**Approval gate:** ${st.pending.length ? `${st.pending.length} item(s) wait for a human` : 'everything is approved'}${st.problems.length ? `, ${st.problems.length} problem(s) to fix` : ''}.`);
line();

if (run) {
  const failed = run.rows.filter((r) => r.status === 'unexpected');
  if (failed.length) {
    line('## Failed: a red test is a shop bug until someone shows otherwise');
    for (const r of failed) {
      const last = r.results.at(-1) ?? {};
      const lines = plain(last.error?.message ?? last.errors?.[0]?.message).split('\n').map((l) => l.trim()).filter(Boolean);
      const message = [lines[0], ...lines.filter((l) => /^(Expected|Received)\b/.test(l))].filter(Boolean).join(' | ');
      const trace = (last.attachments ?? []).find((a) => a.name === 'trace')?.path;
      line(`- [${r.project}] ${r.where} › ${r.title}`);
      if (message) line(`  - ${message}`);
      if (trace) line(`  - trace: \`npx playwright show-trace ${path.relative(process.cwd(), trace)}\``);
    }
    line();
  }
  const flaky = run.rows.filter((r) => r.status === 'flaky');
  if (flaky.length) {
    line('## Flaky: passed only on a retry (the test-reviewer agent should look at these)');
    for (const r of flaky) line(`- [${r.project}] ${r.where} › ${r.title}`);
    line();
  }
  const skipped = new Map();
  for (const r of run.rows.filter((x) => x.status === 'skipped')) {
    const reason = r.annotations.find((a) => a.type === 'skip' || a.type === 'fixme')?.description ?? 'no reason given';
    const key = `${r.where} › ${r.title}: ${reason.replace(/ for \S+ on \w+:/, ':')}`;
    skipped.set(key, [...(skipped.get(key) ?? []), r.project]);
  }
  if (skipped.size) {
    line('## Skipped, with the reason');
    for (const [key, projects] of skipped) line(`- ${key} (${projects.join(', ')})`);
    line();
  }
}

if (st.pending.length || st.problems.length) {
  line('## Waiting for a human');
  for (const p of st.pending) {
    line(`- ${p.kind}: \`${p.file}\`, ${p.what}${p.review && p.review !== 'pass' ? ` (review: ${p.review})` : ''}`);
    for (const d of (p.details ?? []).slice(0, 12)) line(`  - \`${d.trim()}\``);
    if ((p.details ?? []).length > 12) line(`  - ...and more: \`npm run hitl -- diff ${p.file}\``);
  }
  for (const p of st.problems) line(`- problem: \`${p.file}\`, ${p.what}`);
  line();
}
if (st.info.length) {
  line('## Healed without changing what they check (no approval needed; worth a glance)');
  for (const i of st.info) line(`- \`${i.file}\`: ${i.what}`);
  line();
}
if (lint.length) {
  line('## Lint');
  for (const f of lint) line(`- ${f.severity} \`${f.file}:${f.line}\` ${f.rule}: ${f.message}`);
  line();
}
const verdicts = Object.entries(reviews).filter(([, v]) => v.verdict === 'revise');
if (verdicts.length) {
  line('## Reviewer asked for changes');
  for (const [file, v] of verdicts) line(`- \`${file}\` (round ${v.rounds}): ${v.notes || 'see the review notes'}`);
  line();
}
if (fs.existsSync(abs('hitl/findings.md'))) {
  const findings = fs.readFileSync(abs('hitl/findings.md'), 'utf8').trim();
  if (findings) {
    line('## Findings the agents left for you (hitl/findings.md)');
    line(findings);
    line();
  }
}
line('## Next');
line(st.pending.length
  ? '- Read what waits above, then approve at your terminal: `npm run hitl -- approve` (or tell Claude in your own words; it records them).'
  : '- Nothing to approve.');
line('- Open failures and traces in the HTML report: `npx playwright show-report`.');

const text = `${out.join('\n')}\n`;
fs.mkdirSync(abs('playwright-report'), { recursive: true });
fs.writeFileSync(abs('playwright-report/review-packet.md'), text);
process.stdout.write(text);
