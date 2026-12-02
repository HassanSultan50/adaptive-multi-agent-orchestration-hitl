# Product page test plan

## Application Overview

A product page shows the name, price, stock level and description, a quantity field with "Add to cart", and reviews loaded from a third-party reviews service.

## Test Scenarios

### 1. Product page

**Seed:** `tests/seed.spec.ts`

#### 1.1. shows the name, price and stock

**File:** `tests/product.spec.ts`

**Steps:**
  1. Open the page of Trail Running Shoes
    - expect: the heading is "Trail Running Shoes"
    - expect: the price is €89.00
    - expect: the stock line reads "In stock"

#### 1.2. warns when only a few are left

**File:** `tests/product.spec.ts`

**Steps:**
  1. Open the page of Headlamp 400 lm
    - expect: the stock line reads "Only 3 left"

#### 1.3. shows reviews from the reviews service

**File:** `tests/product.spec.ts`

**Steps:**
  1. Mock the reviews service to return an average of 4.6 from 128 reviews for Trail Running Shoes only
  2. Open the page of Trail Running Shoes
    - expect: the reviews summary reads "Rated 4.6 out of 5 from 128 reviews"
    - expect: the first review "Great grip on wet rock." is shown

#### 1.4. says so when the reviews service is unreachable

**File:** `tests/product.spec.ts`

**Steps:**
  1. Open the page of Trail Running Shoes with the reviews service unreachable
    - expect: the reviews area reads "Reviews are unavailable right now."

#### 1.5. says so when the reviews service fails

**File:** `tests/product.spec.ts`

**Steps:**
  1. Mock the reviews service to answer with a server error that still carries a readable reviews body
  2. Open the page of Trail Running Shoes
    - expect: the reviews area reads "Reviews are unavailable right now."
