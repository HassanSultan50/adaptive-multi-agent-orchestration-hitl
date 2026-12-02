import { test as base, expect, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import { REVIEWS } from './test-data';

export const AUTH_FILE = 'playwright/.auth/shopper.json';
// Third-party services the shop calls. Tests mock them; nothing reaches the internet.
export const REVIEWS_API = '**/reviews.example.invalid/v1/products/*';
export const ANALYTICS_API = '**/analytics.example.invalid/collect';

export type AnalyticsEvent = { event: string; [key: string]: unknown };

type Fixtures = {
  /** Every analytics call the page makes, answered by a mock. */
  analyticsEvents: AnalyticsEvent[];
  /** Answers the reviews service for one product with the data in test-data.ts. */
  mockReviews: (slug: keyof typeof REVIEWS) => Promise<void>;
  /** An axe-core scan limited to WCAG 2.1 A and AA rules. */
  axe: () => AxeBuilder;
};

export const test = base.extend<Fixtures>({
  // Anything that is not the shop under test is aborted unless a test mocks it, so a
  // third-party outage never fails the suite and no test talks to a real service. WebSockets
  // are closed the same way; service workers are blocked in playwright.config.ts, so their
  // requests pass through these routes too.
  context: async ({ context, baseURL }, use) => {
    const shopHost = new URL(baseURL ?? 'http://127.0.0.1').host;
    await context.route((url) => url.host !== shopHost, (route) => route.abort('blockedbyclient'));
    await context.routeWebSocket((url) => url.host !== shopHost, (ws) => ws.close({ code: 1008, reason: 'blocked by the test suite' }));
    await use(context);
  },
  analyticsEvents: async ({ context }, use) => {
    const events: AnalyticsEvent[] = [];
    await context.route(ANALYTICS_API, async (route) => {
      events.push(JSON.parse(route.request().postData() ?? '{}'));
      await route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*' } });
    });
    await use(events);
  },
  mockReviews: async ({ context }, use) => {
    await use(async (slug) => {
      // Only this product's reviews are answered; a request for any other product stays blocked.
      await context.route(`**/reviews.example.invalid/v1/products/${slug}`, (route) =>
        route.fulfill({ json: REVIEWS[slug], headers: { 'access-control-allow-origin': '*' } }),
      );
    });
  },
  axe: async ({ page }, use) => {
    await use(() => new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']));
  },
});

export { expect };

/** axe results reduced to what a person needs to fix them. */
export function violations(results: { violations: Array<{ id: string; impact?: string | null; nodes: Array<{ target: unknown }> }> }) {
  return results.violations.map((v) => ({ rule: v.id, impact: v.impact, targets: v.nodes.map((n) => String(n.target)) }));
}

/**
 * Screenshot baselines are per platform and per browser project, and only a human creates them
 * (npm run baselines:update, then npm run hitl -- approve). Without an approved baseline a visual
 * test is skipped with this reason, and the review packet lists it.
 */
export function missingBaseline(testInfo: TestInfo, name: string): string {
  if (process.env.HITL_UPDATING_BASELINES === '1') return '';
  const file = testInfo.snapshotPath(name, { kind: 'screenshot' });
  return fs.existsSync(file)
    ? ''
    : `No approved baseline "${name}" for ${testInfo.project.name} on ${process.platform}: a human runs npm run baselines:update, then npm run hitl -- approve`;
}
