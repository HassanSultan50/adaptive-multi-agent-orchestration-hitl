// spec: specs/product.md
// seed: tests/seed.spec.ts
import { test, expect, REVIEWS_API } from './support/fixtures';
import { PRODUCTS, REVIEWS } from './support/test-data';

test.describe('Product page', () => {
  test('shows the name, price and stock', async ({ page }) => {
    await page.goto(`/products/${PRODUCTS.shoes.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(PRODUCTS.shoes.name);
    await expect(page.getByTestId('price')).toHaveText(PRODUCTS.shoes.price);
    await expect(page.getByTestId('stock')).toHaveText('In stock');
  });

  test('warns when only a few are left', async ({ page }) => {
    await page.goto(`/products/${PRODUCTS.headlamp.slug}`);
    await expect(page.getByTestId('stock')).toHaveText('Only 3 left');
  });

  test('shows reviews from the reviews service', async ({ page, mockReviews }) => {
    await mockReviews('trail-running-shoes');
    await page.goto(`/products/${PRODUCTS.shoes.slug}`);
    await expect(page.getByTestId('reviews-summary')).toHaveText('Rated 4.6 out of 5 from 128 reviews');
    await expect(page.getByTestId('reviews')).toContainText('Great grip on wet rock.');
  });

  test('says so when the reviews service is unreachable', async ({ page }) => {
    // No mock here: the shared fixtures abort every request outside the shop, so the service is unreachable.
    await page.goto(`/products/${PRODUCTS.shoes.slug}`);
    await expect(page.getByTestId('reviews')).toHaveText('Reviews are unavailable right now.');
  });

  test('says so when the reviews service fails', async ({ page, context }) => {
    // A server error with a readable body: the shop must go by the status, not by whether the body parses.
    await context.route(REVIEWS_API, (route) =>
      route.fulfill({ status: 500, json: REVIEWS['trail-running-shoes'], headers: { 'access-control-allow-origin': '*' } }),
    );
    await page.goto(`/products/${PRODUCTS.shoes.slug}`);
    await expect(page.getByTestId('reviews')).toHaveText('Reviews are unavailable right now.');
  });
});
