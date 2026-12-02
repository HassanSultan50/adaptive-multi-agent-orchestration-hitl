// spec: specs/quality.md
// seed: tests/seed.spec.ts
// Baselines are per platform and per project, created and approved by a human only.
// Without an approved baseline a test is skipped with the reason, and the review packet lists it.
import { test, expect, missingBaseline } from './support/fixtures';
import { Shop } from './support/shop';
import { PRODUCTS } from './support/test-data';

test.describe('Visual checks', { tag: '@visual' }, () => {
  test('home page', async ({ page }, testInfo) => {
    const missing = missingBaseline(testInfo, 'home.png');
    test.skip(missing !== '', missing);
    await page.goto('/');
    await expect(page).toHaveScreenshot('home.png', {
      fullPage: true,
      // The countdown changes every second and the recommendations are random.
      mask: [page.getByTestId('deal-countdown'), page.getByTestId('recommendations')],
    });
  });

  test('product page with reviews', async ({ page, mockReviews }, testInfo) => {
    const missing = missingBaseline(testInfo, 'product.png');
    test.skip(missing !== '', missing);
    await mockReviews('trail-running-shoes');
    await page.goto(`/products/${PRODUCTS.shoes.slug}`);
    await expect(page.getByTestId('reviews-summary')).toBeVisible();
    await expect(page).toHaveScreenshot('product.png', { fullPage: true });
  });

  test('cart with one item', async ({ page }, testInfo) => {
    const missing = missingBaseline(testInfo, 'cart.png');
    test.skip(missing !== '', missing);
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await expect(shop.cartCount).toHaveText('1');
    await expect(page).toHaveScreenshot('cart.png', { fullPage: true });
  });
});
