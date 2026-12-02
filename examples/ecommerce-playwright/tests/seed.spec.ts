// Seed for Playwright's planner and generator agents: every scenario starts from here.
// It uses the shared fixtures, so third-party calls are blocked unless a test mocks them.
import { test, expect } from './support/fixtures';

test.describe('Seed', () => {
  test('seed', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});
