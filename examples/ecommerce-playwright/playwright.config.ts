import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// BASE_URL points the suite at your own staging shop. Without it, the bundled demo shop starts.
const port = Number(process.env.SHOP_PORT ?? 3100);
const baseURL = process.env.BASE_URL ?? `http://127.0.0.1:${port}`;

// The suite runs only against hosts a human listed in hitl/config.json "allowedTargets": a shop
// you own or have written permission to test, never one where an order or a payment would be real.
const { allowedTargets } = JSON.parse(fs.readFileSync(path.join(__dirname, 'hitl', 'config.json'), 'utf8'));
if (!allowedTargets.includes(new URL(baseURL).hostname)) {
  throw new Error(`${baseURL} is not in "allowedTargets" of hitl/config.json. Add a host only with the shop owner's permission, and never a live shop where orders are real.`);
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL,
    testIdAttribute: 'data-testid',
    // Requests a service worker would answer must reach the routes in tests/support/fixtures.ts.
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  expect: {
    toHaveScreenshot: { animations: 'disabled', caret: 'hide', maxDiffPixelRatio: 0.01 },
  },
  // Baselines change only when a human runs `npm run baselines:update` and approves the result.
  updateSnapshots: 'none',
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{projectName}/{testFilePath}/{arg}{ext}',
  projects: [
    { name: 'setup', testMatch: /.*\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, dependencies: ['setup'], grepInvert: /@visual/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, dependencies: ['setup'], grepInvert: /@visual/ },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] }, dependencies: ['setup'] },
    { name: 'mobile-safari', use: { ...devices['iPhone 15'] }, dependencies: ['setup'], grepInvert: /@visual/ },
  ],
  webServer: process.env.BASE_URL
    ? undefined
    : {
        command: 'node demo-shop/server.mjs',
        url: `${baseURL}/health`,
        reuseExistingServer: !process.env.CI,
        env: { PORT: String(port) },
      },
});
