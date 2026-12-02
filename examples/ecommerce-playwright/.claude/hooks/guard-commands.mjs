#!/usr/bin/env node
// PreToolUse hook for Bash. Blocks the shell routes around the approval gate: updating screenshot
// baselines, and writing, moving or restoring the approval records, the baselines, the test data,
// the configuration or the gate's own files directly. Exit 2 blocks the command and tells the
// agent why.
import fs from 'node:fs';

const block = (message) => {
  process.stderr.write(`BLOCKED by the approval gate: ${message}\n`);
  process.exit(2);
};
// A guard that cannot do its job fails closed: any unexpected error blocks the call.
process.on('uncaughtException', (e) => block(`the gate could not check this command (${e.message}); fix the cause or ask the human.`));

const input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
const cmd = String(input.tool_input?.command ?? '');

const updatesBaselines = /\bplaywright\s+test\b[^\n]*\s(-u|--update-snapshots)(?=\s|=|$)/.test(cmd)
  || /\bnpm\s+(run\s+)?test\b[^\n]*\s(-u|--update-snapshots)(?=\s|=|$)/.test(cmd)
  || /\b(baselines:update|update-baselines\.mjs)\b/.test(cmd);
if (updatesBaselines) {
  block('screenshot baselines are a human\'s to update: they run npm run baselines:update in their own terminal, look at the images and approve them.');
}

const writes = (name) => new RegExp(
  `(>{1,2}\\s*\\S*${name})|((^|[\\s;&|(])(rm|mv|cp|tee|truncate|ln)\\s[^\\n]*${name})|(sed\\s+-i[^\\n]*${name})|(perl\\s+-\\w*i[^\\n]*${name})|`
  + `(\\bgit\\s+(checkout|restore|rm|mv)\\b[^\\n]*${name})|((writeFile|unlink|rmSync|renameSync|copyFile)\\w*\\([^\\n]*${name})`,
).test(cmd);
if (writes('(approvals|reviews)\\.json')) {
  block('the approval records are written only by "npm run hitl" (approvals by a human, reviews by the reviewer\'s review command).');
}
if (writes('__screenshots__')) {
  block('screenshot baselines are the human\'s: removing or replacing one would switch a visual check off or change what it expects.');
}
const { CONFIG } = await import(new URL('../../hitl/state.mjs', import.meta.url));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const guarded = [...CONFIG.dataFiles, ...(CONFIG.configFiles ?? [])].map(escape);
if (writes(`(${guarded.join('|')})`)) {
  block('the test data, the suite\'s configuration and the gate\'s own files are the human\'s: describe the change in hitl/findings.md and let the human make it.');
}
process.exit(0);
