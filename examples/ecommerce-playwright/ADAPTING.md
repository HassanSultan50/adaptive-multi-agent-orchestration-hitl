# Pointing the suite at your own shop

The demo shop shows the patterns. Your shop will differ in markup, data, payments and
accounts. These steps keep the safety rules (`RULES.md`) while you move over.

## 1. Get permission and a test environment

- Test a **staging** shop you own, or one whose owner gave you written permission. Never
  production: an order there is a real order, and a load of test traffic is a real load.
- Ask the developers for a staging shop whose payment provider is in **test mode**, a few
  **test accounts**, and, if they can, a way to reset test data (a seed script or an API).
- If staging sits behind bot protection or a CAPTCHA, ask them to allowlist your CI runner or
  switch it off on staging. Never try to get around a CAPTCHA.

## 2. Allow the host and set the address

Add the staging host to `allowedTargets` in `hitl/config.json`, yourself: the configuration
is approved like test data, so agents are blocked from editing it. The suite refuses any host
that is not listed:

```json
"allowedTargets": ["127.0.0.1", "localhost", "staging.your-shop.example"]
```

Then approve the change: `npm run hitl -- approve --only config`.

Then run against it:

```bash
BASE_URL=https://staging.your-shop.example npx playwright test
```

With `BASE_URL` set, the demo shop does not start. In CI, store `BASE_URL` and every password
as repository secrets, never in files.

## 3. Accounts and sessions

- Put the test account in environment variables (`DEMO_SHOP_EMAIL`, `DEMO_SHOP_PASSWORD`, or
  your own names in `tests/support/test-data.ts`), never in the code.
- `tests/auth.setup.ts` signs in once and saves the session to `playwright/.auth/` (git
  ignores it). Add one setup per role you need, for example a shopper and an admin.

## 4. Payments

- Use only your provider's **test mode** and the **test card numbers it publishes**. The demo
  uses the familiar ones (4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined,
  4000 0027 6000 3184 asks for 3-D Secure); check your provider's list and put its numbers in
  `TEST_CARDS` and in `allowedTestCards` of `hitl/config.json`. The lint refuses any other
  card-like number.
- Card fields usually live in the provider's iframes. Reach them with
  `page.locator('iframe[title="..."]').contentFrame()` or `page.frameLocator(...)`, matching
  the frame by its title, then use `getByLabel` or `getByPlaceholder` inside it. Add a
  `// hitl-lint-allow css-or-xpath: provider iframe` comment above that one line.
- 3-D Secure test flows open a challenge page or frame. Test the pass and the fail path.

## 5. Third parties

Open the browser's network tab on your shop and list every host that is not the shop:
analytics, reviews, chat, recommendations, A/B testing, maps. `tests/support/fixtures.ts`
already aborts them all. Mock the ones a test depends on with `context.route(...)` and
`route.fulfill(...)`, like `mockReviews` and `analyticsEvents`. Keep at least one test per
service for the "service is down" case.

## 6. Cookie banners and pop-ups

Handle them once, in the fixtures, instead of in every test:

```ts
await page.addLocatorHandler(page.getByRole('button', { name: 'Only necessary cookies' }), async (button) => {
  await button.click();
});
```

## 7. Selectors

Prefer what a user sees: `getByRole`, `getByLabel`, `getByText`. Where that is ambiguous, ask
the developers for `data-testid` attributes on the key elements (cart count, totals, order
number, stock status) and use `getByTestId`. The lint flags CSS classes, DOM paths and XPath.

## 8. Plans and tests for your flows

1. Edit `tests/seed.spec.ts` so it opens your shop and gets past any banner.
2. Ask the planner agent for a plan per flow (search, product, cart, coupon, checkout,
   account, out of stock), read each plan, fix what is wrong, approve it.
3. Generate the tests, run the lint and the test-reviewer agent, approve.
4. Move the facts the tests rely on (product names, prices, codes) into
   `tests/support/test-data.ts`. Prefer products the developers keep stable on staging for
   testing; a sale that changes a price should not break the suite.

## 9. Screenshot baselines

Create them where they will be compared. For CI that means Linux: run the workflow with
"Propose visual baselines" ticked, download the images, look at each one, commit them under
`tests/__screenshots__/linux/`, then `npm run hitl -- approve --only baseline`. Mask everything
that changes on its own: dates, countdowns, prices on sale, recommendations, order numbers.

## 10. Remove the demo

When your own tests run, delete `demo-shop/`, the demo plans in `specs/` and their tests, the
demo entries in `tests/support/test-data.ts`, and the `webServer` block in
`playwright.config.ts`. Keep `hitl/`, `.claude/`, `tests/support/fixtures.ts` and the CI
workflow. Then approve the new state: `npm run hitl -- approve`.
