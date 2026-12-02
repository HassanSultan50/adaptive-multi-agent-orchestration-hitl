// spec: specs/out-of-stock.md
// seed: tests/seed.spec.ts
import { test, expect } from './support/fixtures';
import { Shop } from './support/shop';
import { CUSTOMER, PRODUCTS } from './support/test-data';

test.describe('Out of stock', () => {
  test('cannot be added to the cart', async ({ page }) => {
    await page.goto(`/products/${PRODUCTS.jacket.slug}`);
    await expect(page.getByTestId('stock')).toHaveText('Out of stock');
    await expect(page.getByRole('button', { name: 'Add to cart' })).toBeDisabled();
  });

  test('lets a shopper ask to hear when it is back', async ({ page }) => {
    await page.goto(`/products/${PRODUCTS.jacket.slug}`);
    await page.getByLabel('Email me when it is back').fill(CUSTOMER.email);
    await page.getByRole('button', { name: 'Notify me' }).click();
    await expect(new Shop(page).status).toHaveText(`We will email ${CUSTOMER.email} when ${PRODUCTS.jacket.name} is back in stock.`);
  });

  test('rejects an invalid email for the reminder', async ({ page }) => {
    await page.goto(`/products/${PRODUCTS.jacket.slug}`);
    await page.getByLabel('Email me when it is back').fill('not-an-email');
    await page.getByRole('button', { name: 'Notify me' }).click();
    await expect(new Shop(page).alert).toHaveText('Enter a valid email address.');
  });

  test('is marked in search results', async ({ page }) => {
    await page.goto('/search?q=gaiters');
    await expect(page.getByTestId('product-card').filter({ hasText: PRODUCTS.gaiters.name })).toContainText('Out of stock');
  });
});
