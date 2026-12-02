// spec: specs/coupon.md
// seed: tests/seed.spec.ts
import { test, expect } from './support/fixtures';
import { Shop } from './support/shop';
import { COUPONS, PRODUCTS } from './support/test-data';

test.describe('Coupons', () => {
  test('applies a percentage coupon', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await shop.applyCoupon(COUPONS.percent);
    await expect(shop.status).toHaveText('Coupon SAVE10 applied: 10% off.');
    await expect(shop.amount('discount')).toHaveText('-€8.90');
    await expect(shop.amount('shipping')).toHaveText('€4.90');
    await expect(shop.amount('total')).toHaveText('€85.00');
  });

  test('applies free shipping', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await shop.applyCoupon(COUPONS.freeShipping);
    await expect(shop.status).toHaveText('Coupon FREESHIP applied: free standard shipping.');
    await expect(shop.amount('shipping')).toHaveText('Free');
    await expect(shop.amount('total')).toHaveText('€89.00');
  });

  test('rejects an expired coupon', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await shop.applyCoupon(COUPONS.expired);
    await expect(shop.alert).toHaveText('This coupon has expired.');
    await expect(shop.amount('discount')).toHaveCount(0);
    await expect(shop.amount('total')).toHaveText('€93.90');
  });

  test('rejects an unknown coupon', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await shop.applyCoupon(COUPONS.unknown);
    await expect(shop.alert).toHaveText('Unknown coupon code.');
    await expect(shop.amount('total')).toHaveText('€93.90');
  });

  test('enforces a minimum spend', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.socks.slug, 1);
    await shop.applyCoupon(COUPONS.minimumSpend);
    await expect(shop.alert).toHaveText('WELCOME5 needs a subtotal of €50.00 or more.');
    await expect(shop.amount('discount')).toHaveCount(0);
  });

  test('removes a coupon', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await shop.applyCoupon(COUPONS.percent);
    await expect(shop.amount('total')).toHaveText('€85.00');
    await page.getByRole('button', { name: 'Remove coupon' }).click();
    await expect(shop.status).toHaveText('Coupon removed.');
    await expect(shop.amount('total')).toHaveText('€93.90');
  });
});
