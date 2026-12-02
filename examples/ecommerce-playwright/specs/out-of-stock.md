# Out-of-stock test plan

## Application Overview

Rain Jacket and Trail Gaiters are out of stock. Their pages disable "Add to cart" and offer an email reminder instead; search results mark them.

## Test Scenarios

### 1. Out of stock

**Seed:** `tests/seed.spec.ts`

#### 1.1. cannot be added to the cart

**File:** `tests/out-of-stock.spec.ts`

**Steps:**
  1. Open the page of Rain Jacket
    - expect: the stock line reads "Out of stock"
    - expect: "Add to cart" is disabled

#### 1.2. lets a shopper ask to hear when it is back

**File:** `tests/out-of-stock.spec.ts`

**Steps:**
  1. On Rain Jacket, enter buyer@example.test under "Email me when it is back" and click "Notify me"
    - expect: the message reads "We will email buyer@example.test when Rain Jacket is back in stock."

#### 1.3. rejects an invalid email for the reminder

**File:** `tests/out-of-stock.spec.ts`

**Steps:**
  1. On Rain Jacket, enter "not-an-email" and click "Notify me"
    - expect: an alert reads "Enter a valid email address."

#### 1.4. is marked in search results

**File:** `tests/out-of-stock.spec.ts`

**Steps:**
  1. Search for "gaiters"
    - expect: the Trail Gaiters card says "Out of stock"
