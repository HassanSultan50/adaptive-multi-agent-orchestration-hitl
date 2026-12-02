// spec: specs/account.md
// Signs in once and saves the session to storageState, so account tests start signed in.
import { test as setup, expect, AUTH_FILE } from './support/fixtures';
import { DEMO_ACCOUNT } from './support/test-data';

setup('sign in as the demo shopper', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(DEMO_ACCOUNT.email);
  await page.getByLabel('Password').fill(DEMO_ACCOUNT.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your account');
  await page.context().storageState({ path: AUTH_FILE });
});
