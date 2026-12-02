// spec: specs/cart.md
// seed: tests/seed.spec.ts
import { test, expect } from './support/fixtures';
import { Shop } from './support/shop';
import { PRODUCTS } from './support/test-data';

test.describe('Cart', () => {
  test('adds a product to the cart', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await expect(shop.status).toHaveText(`Added ${PRODUCTS.shoes.name} to your cart.`);
    await expect(shop.cartCount).toHaveText('1');
    await expect(shop.cartLine(PRODUCTS.shoes.name).getByTestId('line-total')).toHaveText('€89.00');
    await expect(shop.amount('subtotal')).toHaveText('€89.00');
    await expect(shop.amount('shipping')).toHaveText('€4.90');
    await expect(shop.amount('total')).toHaveText('€93.90');
  });

  test('changes the quantity and updates the totals', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await expect(shop.cartCount).toHaveText('1');
    await shop.setQuantity(PRODUCTS.shoes.name, 2);
    await expect(shop.status).toHaveText(`Updated ${PRODUCTS.shoes.name}.`);
    await expect(shop.cartCount).toHaveText('2');
    await expect(shop.cartLine(PRODUCTS.shoes.name).getByTestId('line-total')).toHaveText('€178.00');
    await expect(shop.amount('shipping')).toHaveText('Free');
    await expect(shop.amount('total')).toHaveText('€178.00');
  });

  test('removes a product', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 1);
    await expect(shop.cartCount).toHaveText('1');
    await shop.removeFromCart(PRODUCTS.shoes.name);
    await expect(shop.status).toHaveText(`Removed ${PRODUCTS.shoes.name}.`);
    await expect(page.getByTestId('cart-empty')).toHaveText('Your cart is empty.');
    await expect(shop.cartCount).toHaveText('0');
  });

  test('refuses more than the stock', async ({ page }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.headlamp.slug, 4);
    await expect(shop.alert).toHaveText('Only 3 left in stock.');
    await expect(page).toHaveURL(new RegExp(`/products/${PRODUCTS.headlamp.slug}$`));
    await expect(shop.cartCount).toHaveText('0');
  });

  test('reports add_to_cart to analytics', async ({ page, analyticsEvents }) => {
    const shop = new Shop(page);
    await shop.addToCart(PRODUCTS.shoes.slug, 2);
    // Exactly one event: a shop that reports the same add twice inflates its numbers.
    await expect.poll(() => analyticsEvents.filter((e) => e.event === 'add_to_cart')).toEqual([
      { event: 'add_to_cart', product: PRODUCTS.shoes.slug, quantity: 2, value: 178, currency: 'EUR' },
    ]);
  });
});
