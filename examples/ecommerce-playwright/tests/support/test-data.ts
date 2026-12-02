// The data the suite relies on. The approval gate binds this whole file by its hash,
// because changing a price, a code or a card here can turn a real bug into a passing test.

export const PRODUCTS = {
  shoes: { slug: 'trail-running-shoes', name: 'Trail Running Shoes', price: '€89.00' },
  socks: { slug: 'merino-wool-socks', name: 'Merino Wool Socks (3-pack)', price: '€24.00' },
  headlamp: { slug: 'headlamp-400', name: 'Headlamp 400 lm', price: '€39.90' },
  backpack: { slug: 'trail-backpack-20l', name: 'Trail Backpack 20 L', price: '€74.00' },
  gaiters: { slug: 'trail-gaiters', name: 'Trail Gaiters', price: '€29.00' },
  jacket: { slug: 'rain-jacket', name: 'Rain Jacket', price: '€129.00' },
} as const;

export const COUPONS = {
  percent: 'SAVE10',
  freeShipping: 'FREESHIP',
  minimumSpend: 'WELCOME5',
  expired: 'EXPIRED20',
  unknown: 'NOPE-123',
} as const;

// Test card numbers of the sandbox payment page. They follow the numbers payment providers
// publish for their test modes. A real card number never belongs in a test.
export const TEST_CARDS = {
  succeeds: '4242 4242 4242 4242',
  declined: '4000 0000 0000 0002',
  needsAuthentication: '4000 0027 6000 3184',
  notATestCard: '1234 5678 9012 3456',
  expiry: '12/34',
  cvc: '123',
} as const;

export const CUSTOMER = {
  email: 'buyer@example.test',
  name: 'Alex Example',
  address: 'Example Street 1',
  city: 'Springfield',
  postcode: '12345',
  country: 'DE',
} as const;

// The demo shop's test account. Point DEMO_SHOP_PASSWORD at your own staging test account.
export const DEMO_ACCOUNT = {
  email: process.env.DEMO_SHOP_EMAIL ?? 'shopper@example.test',
  password: process.env.DEMO_SHOP_PASSWORD ?? 'demo-shop-only',
  pastOrder: 'DS-1001',
} as const;

// What the mocked reviews service returns.
export const REVIEWS = {
  'trail-running-shoes': {
    average: 4.6,
    count: 128,
    reviews: [
      { author: 'Sam', rating: 5, text: 'Great grip on wet rock.' },
      { author: 'Ria', rating: 4, text: 'Comfortable from the first run.' },
    ],
  },
} as const;
