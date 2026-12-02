// spec: specs/checkout.md
// seed: tests/seed.spec.ts
// Payments run through the sandbox payment page with test card numbers only. No real order is placed.
import { test, expect } from './support/fixtures';
import { Shop } from './support/shop';
import { CUSTOMER, PRODUCTS, TEST_CARDS } from './support/test-data';

test.describe('Checkout', () => {
  test.beforeEach(async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await expect(shop.cartCount).toHaveText('1');
    await page.goto('/checkout');
  });

  test('pays with a test card and confirms the order', async ({ page, analyticsEvents }) => {
    const shop = new Shop(page);
    await shop.fillShipping(CUSTOMER);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(shop.heading).toHaveText('Pay €93.90');
    await shop.payWithCard(TEST_CARDS.succeeds);
    await expect(shop.heading).toHaveText('Thank you! Your order is confirmed.');
    await expect(page.getByTestId('order-number')).toHaveText(/^DS-[A-Z0-9]{6}$/);
    await expect(page.getByTestId('order-total')).toHaveText('€93.90');
    await expect(shop.cartCount).toHaveText('0');
    // Exactly one purchase, for this order and this amount: revenue reporting is money too.
    const order = await page.getByTestId('order-number').textContent();
    await expect.poll(() => analyticsEvents.filter((e) => e.event === 'purchase')).toEqual([
      { event: 'purchase', order, value: 93.9, currency: 'EUR' },
    ]);
  });

  test('charges express delivery', async ({ page }) => {
    const shop = new Shop(page);
    await shop.fillShipping(CUSTOMER);
    await page.getByLabel(/^Express/).check();
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(shop.heading).toHaveText('Pay €98.90');
  });

  test('shows a decline for the declined test card', async ({ page }) => {
    const shop = new Shop(page);
    await shop.fillShipping(CUSTOMER);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await shop.payWithCard(TEST_CARDS.declined);
    await expect(shop.alert).toHaveText('Your card was declined.');
    await expect(shop.heading).toHaveText('Pay €93.90');
  });

  test('completes 3-D Secure authentication', async ({ page }) => {
    const shop = new Shop(page);
    await shop.fillShipping(CUSTOMER);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await shop.payWithCard(TEST_CARDS.needsAuthentication);
    await expect(shop.heading).toHaveText('Authenticate your payment');
    await page.getByRole('button', { name: 'Complete authentication' }).click();
    await expect(shop.heading).toHaveText('Thank you! Your order is confirmed.');
  });

  test('keeps the order open when authentication fails', async ({ page }) => {
    const shop = new Shop(page);
    await shop.fillShipping(CUSTOMER);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await shop.payWithCard(TEST_CARDS.needsAuthentication);
    await page.getByRole('button', { name: 'Fail authentication' }).click();
    await expect(shop.alert).toHaveText('Authentication failed. Try another card.');
    await expect(shop.heading).toHaveText('Pay €93.90');
  });

  test('refuses card numbers that are not test cards', async ({ page }) => {
    const shop = new Shop(page);
    await shop.fillShipping(CUSTOMER);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await shop.payWithCard(TEST_CARDS.notATestCard);
    await expect(shop.alert).toHaveText('TestPay only accepts test card numbers in test mode.');
  });

  test('validates the shipping form', async ({ page }) => {
    const shop = new Shop(page);
    await page.getByRole('button', { name: 'Continue to payment' }).click();
    await expect(shop.alert).toContainText('Check your details');
    await expect(shop.alert).toContainText('Enter your email address');
    await expect(shop.alert).toContainText('Choose a country');
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  });
});
