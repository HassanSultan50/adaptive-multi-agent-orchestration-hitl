// spec: specs/account.md
// seed: tests/seed.spec.ts
import { test, expect, AUTH_FILE } from './support/fixtures';
import { Shop } from './support/shop';
import { DEMO_ACCOUNT, PRODUCTS } from './support/test-data';

test.describe('Signed-in shopper', () => {
  // The setup project signed in once and saved the session (tests/auth.setup.ts).
  test.use({ storageState: AUTH_FILE });

  test('sees the account page and past orders', async ({ page }) => {
    await page.goto('/account');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your account');
    await expect(page.getByTestId('signed-in-as')).toHaveText(`Signed in as ${DEMO_ACCOUNT.email}`);
    await expect(page.getByTestId('order-row').filter({ hasText: DEMO_ACCOUNT.pastOrder })).toContainText('Delivered');
  });

  test('gets the checkout email filled in', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.socks.slug, 1);
    await expect(shop.cartCount).toHaveText('1');
    await page.goto('/checkout');
    await expect(page.getByLabel('Email')).toHaveValue(DEMO_ACCOUNT.email);
  });

  test('signs out', async ({ page }) => {
    await page.goto('/account');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(new Shop(page).status).toHaveText('You are signed out.');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  });
});

test.describe('Signing in', () => {
  test('rejects a wrong password', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(DEMO_ACCOUNT.email);
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
  });

  test('sends a signed-out shopper to sign in', async ({ page }) => {
    await page.goto('/account');
    await expect(page).toHaveURL(/\/login\?next=\/account$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
  });
});
