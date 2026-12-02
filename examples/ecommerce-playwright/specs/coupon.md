# Coupon test plan

## Application Overview

The cart takes one coupon at a time: SAVE10 (10% off), FREESHIP (free standard shipping), WELCOME5 (€5.00 off from a €50.00 subtotal) and the expired EXPIRED20. Unknown and expired codes are refused with a message.

## Test Scenarios

### 1. Coupons

**Seed:** `tests/seed.spec.ts`

#### 1.1. applies a percentage coupon

**File:** `tests/coupon.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes (€89.00) to the cart
  2. Enter SAVE10 and click "Apply coupon"
    - expect: the message reads "Coupon SAVE10 applied: 10% off."
    - expect: the discount is -€8.90, shipping €4.90 and the total €85.00

#### 1.2. applies free shipping

**File:** `tests/coupon.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart
  2. Apply FREESHIP
    - expect: the message reads "Coupon FREESHIP applied: free standard shipping."
    - expect: shipping is Free and the total €89.00

#### 1.3. rejects an expired coupon

**File:** `tests/coupon.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart
  2. Apply EXPIRED20
    - expect: an alert reads "This coupon has expired."
    - expect: no discount line, and the total stays €93.90

#### 1.4. rejects an unknown coupon

**File:** `tests/coupon.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart
  2. Apply NOPE-123
    - expect: an alert reads "Unknown coupon code."
    - expect: the total stays €93.90

#### 1.5. enforces a minimum spend

**File:** `tests/coupon.spec.ts`

**Steps:**
  1. Add one pack of Merino Wool Socks (€24.00) to the cart
  2. Apply WELCOME5
    - expect: an alert reads "WELCOME5 needs a subtotal of €50.00 or more."
    - expect: no discount line

#### 1.6. removes a coupon

**File:** `tests/coupon.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart and apply SAVE10
    - expect: the total is €85.00
  2. Click "Remove coupon"
    - expect: the message reads "Coupon removed."
    - expect: the total is back to €93.90
