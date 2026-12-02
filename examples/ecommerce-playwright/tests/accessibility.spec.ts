// spec: specs/quality.md
// seed: tests/seed.spec.ts
import { test, expect, violations } from './support/fixtures';
import { Shop } from './support/shop';
import { PRODUCTS } from './support/test-data';

test.describe('Accessibility, WCAG 2.1 A and AA', () => {
  // Each page with the heading that proves the right page loaded before it is scanned.
  const pages = [
    ['home page', '/', 'Gear for the trail'],
    ['search results', '/search?q=trail', 'Search results'],
    ['product page', `/products/${PRODUCTS.shoes.slug}`, PRODUCTS.shoes.name],
    ['out-of-stock product page', `/products/${PRODUCTS.jacket.slug}`, PRODUCTS.jacket.name],
    ['sign-in page', '/login', 'Sign in'],
  ] as const;

  for (const [name, path, heading] of pages) {
    test(`${name} has no axe violations`, async ({ page, axe }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      expect(violations(await axe().analyze())).toEqual([]);
    });
  }

  test('cart and checkout have no axe violations', async ({ page, axe }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await expect(shop.cartCount).toHaveText('1');
    await expect(shop.heading).toHaveText('Your cart');
    expect(violations(await axe().analyze())).toEqual([]);
    await page.goto('/checkout');
    await expect(shop.heading).toHaveText('Checkout');
    expect(violations(await axe().analyze())).toEqual([]);
  });
});
