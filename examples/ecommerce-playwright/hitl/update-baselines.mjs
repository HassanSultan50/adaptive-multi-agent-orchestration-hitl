#!/usr/bin/env node
// For a human only: render screenshot baselines for the visual tests so you can look at them,
// then approve them with `npm run hitl -- approve --only baseline`. Refused without a terminal,
// in CI and in scheduled runs, and Claude Code's hooks block agents from running it.
//   npm run baselines:update                 all visual tests in every project that runs them
//   npm run baselines:update -- --project=chromium
import { spawnSync } from 'node:child_process';

if (process.env.CI || process.env.HITL_SCHEDULED_RUN || !(process.stdin.isTTY && process.stdout.isTTY)) {
  console.error('REFUSED: baselines are updated by a human at a terminal, never by CI, a scheduled run or an agent.');
  process.exit(3);
}
const run = spawnSync('npx', ['playwright', 'test', '--grep', '@visual', '--update-snapshots=changed', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, HITL_UPDATING_BASELINES: '1' },
  shell: process.platform === 'win32',
});
if (run.status === 0) {
  console.log('\nNew or changed baselines are in tests/__screenshots__/ (git status lists them).');
  console.log('Open each image and compare it with the shop. If it is right, approve it: npm run hitl -- approve --only baseline');
}
process.exit(run.status ?? 1);
