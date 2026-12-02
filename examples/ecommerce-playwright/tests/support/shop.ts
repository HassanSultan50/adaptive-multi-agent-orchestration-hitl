import type { Page } from '@playwright/test';
import { CUSTOMER, TEST_CARDS } from './test-data';

// Locators and actions for the shop. No assertions here: what a test checks lives in the
// spec files, where the approval gate can see it.
export class Shop {
  constructor(private readonly page: Page) {}

  get searchBox() { return this.page.getByRole('searchbox', { name: 'Search products' }); }
  get cartCount() { return this.page.getByTestId('cart-count'); }
  get status() { return this.page.getByRole('status'); }
  get alert() { return this.page.getByRole('alert'); }
  get heading() { return this.page.getByRole('heading', { level: 1 }); }
  get resultsSummary() { return this.page.getByTestId('results-summary'); }
  get resultLinks() { return this.page.getByTestId('product-card').getByRole('link'); }

  amount(name: 'subtotal' | 'discount' | 'shipping' | 'total') {
    return this.page.getByTestId(name);
  }

  cartLine(productName: string) {
    return this.page.getByTestId('cart-line').filter({ hasText: productName });
  }

  async search(term: string) {
    await this.searchBox.fill(term);
    await this.searchBox.press('Enter');
  }

  async addToCart(slug: string, quantity: number) {
    await this.page.goto(`/products/${slug}`);
    await this.page.getByLabel('Quantity', { exact: true }).fill(String(quantity));
    await this.page.getByRole('button', { name: 'Add to cart' }).click();
  }

  async setQuantity(productName: string, quantity: number) {
    const line = this.cartLine(productName);
    await line.getByLabel(`Quantity for ${productName}`).fill(String(quantity));
    await line.getByRole('button', { name: 'Update' }).click();
  }

  async removeFromCart(productName: string) {
    await this.cartLine(productName).getByRole('button', { name: `Remove ${productName}` }).click();
  }

  async applyCoupon(code: string) {
    await this.page.getByLabel('Coupon code').fill(code);
    await this.page.getByRole('button', { name: 'Apply coupon' }).click();
  }

  async fillShipping(customer: typeof CUSTOMER) {
    await this.page.getByLabel('Email').fill(customer.email);
    await this.page.getByLabel('Full name').fill(customer.name);
    await this.page.getByLabel('Street address').fill(customer.address);
    await this.page.getByLabel('City').fill(customer.city);
    await this.page.getByLabel('Postcode').fill(customer.postcode);
    await this.page.getByLabel('Country').selectOption(customer.country);
  }

  async payWithCard(cardNumber: string) {
    await this.page.getByLabel('Card number').fill(cardNumber);
    await this.page.getByLabel('Expiry date').fill(TEST_CARDS.expiry);
    await this.page.getByLabel('Security code').fill(TEST_CARDS.cvc);
    await this.page.getByLabel('Name on card').fill(CUSTOMER.name);
    await this.page.getByRole('button', { name: /^Pay / }).click();
  }
}
