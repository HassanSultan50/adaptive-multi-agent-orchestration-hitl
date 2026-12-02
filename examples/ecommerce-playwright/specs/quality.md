# Accessibility and visual test plan

## Application Overview

Checks that cut across the flows: every key page passes the axe-core WCAG 2.1 A and AA rules, and the key pages look the same as their approved screenshots. Screenshots mask what changes on its own (the deal countdown and the random recommendations). Screenshot baselines are per platform and per browser project; only a human creates and approves them.

## Test Scenarios

### 1. Accessibility, WCAG 2.1 A and AA

**Seed:** `tests/seed.spec.ts`

#### 1.1. key pages have no axe violations

**File:** `tests/accessibility.spec.ts`

**Steps:**
  1. Open the home page, the search results for "trail", the page of Trail Running Shoes, the page of Rain Jacket and the sign-in page
    - expect: each shows its own heading (so the right page loaded)
  2. Run axe on each
    - expect: no violations on any of them

#### 1.2. cart and checkout have no axe violations

**File:** `tests/accessibility.spec.ts`

**Steps:**
  1. Add Trail Running Shoes to the cart
    - expect: the cart page shows "Your cart"
  2. Run axe on the cart
    - expect: no violations
  3. Open checkout
    - expect: the page shows "Checkout"
  4. Run axe
    - expect: no violations

### 2. Visual checks

**Seed:** `tests/seed.spec.ts`

#### 2.1. home page

**File:** `tests/visual.spec.ts`

**Steps:**
  1. Open the home page
    - expect: it matches the approved full-page screenshot, with the countdown and the recommendations masked

#### 2.2. product page with reviews

**File:** `tests/visual.spec.ts`

**Steps:**
  1. Mock the reviews service and open Trail Running Shoes
    - expect: it matches the approved full-page screenshot

#### 2.3. cart with one item

**File:** `tests/visual.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart
    - expect: it matches the approved full-page screenshot
