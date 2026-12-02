// spec: specs/search.md
// seed: tests/seed.spec.ts
import { test, expect } from './support/fixtures';
import { Shop } from './support/shop';
import { PRODUCTS } from './support/test-data';

test.describe('Search', () => {
  test('finds a product by name', async ({ page }) => {
    const shop = new Shop(page);
    await page.goto('/');
    await shop.search('socks');
    await expect(page).toHaveURL(/\/search\?q=socks/);
    await expect(shop.resultsSummary).toHaveText('1 product for “socks”');
    await expect(shop.resultLinks).toHaveText([PRODUCTS.socks.name]);
  });

  test('shows an empty state when nothing matches', async ({ page }) => {
    const shop = new Shop(page);
    await page.goto('/');
    await shop.search('unicorn');
    await expect(shop.resultsSummary).toHaveText('No products match “unicorn”.');
    await expect(shop.resultLinks).toHaveCount(0);
  });

  test('sorts results by price', async ({ page }) => {
    const shop = new Shop(page);
    await page.goto('/search?q=trail');
    await expect(shop.resultLinks).toHaveText([PRODUCTS.shoes.name, PRODUCTS.backpack.name, PRODUCTS.gaiters.name]);
    await page.getByLabel('Sort by').selectOption({ label: 'Price: low to high' });
    await page.getByRole('button', { name: 'Sort' }).click();
    await expect(shop.resultLinks).toHaveText([PRODUCTS.gaiters.name, PRODUCTS.backpack.name, PRODUCTS.shoes.name]);
  });
});
