# Cart test plan

## Application Overview

The cart lists each product with its price, a quantity field with Update, the line total and Remove. The order summary shows the subtotal, any discount, shipping (€4.90, free from €100.00) and the total. Adding to the cart reports an add_to_cart event to a third-party analytics service.

## Test Scenarios

### 1. Cart

**Seed:** `tests/seed.spec.ts`

#### 1.1. adds a product to the cart

**File:** `tests/cart.spec.ts`

**Steps:**
  1. Open Trail Running Shoes, set the quantity to 1 and click "Add to cart"
    - expect: the message reads "Added Trail Running Shoes to your cart."
    - expect: the cart count is 1
    - expect: the line total is €89.00
    - expect: the subtotal is €89.00, shipping €4.90 and the total €93.90

#### 1.2. changes the quantity and updates the totals

**File:** `tests/cart.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart
  2. Set the quantity of Trail Running Shoes to 2 and click Update
    - expect: the message reads "Updated Trail Running Shoes."
    - expect: the cart count is 2
    - expect: the line total is €178.00
    - expect: shipping is Free and the total is €178.00

#### 1.3. removes a product

**File:** `tests/cart.spec.ts`

**Steps:**
  1. Add one pair of Trail Running Shoes to the cart
  2. Click "Remove Trail Running Shoes"
    - expect: the message reads "Removed Trail Running Shoes."
    - expect: the cart reads "Your cart is empty."
    - expect: the cart count is 0

#### 1.4. refuses more than the stock

**File:** `tests/cart.spec.ts`

**Steps:**
  1. Open Headlamp 400 lm (3 in stock), set the quantity to 4 and click "Add to cart"
    - expect: an alert reads "Only 3 left in stock."
    - expect: the shopper stays on the product page
    - expect: the cart count is 0

#### 1.5. reports add_to_cart to analytics

**File:** `tests/cart.spec.ts`

**Steps:**
  1. Mock the analytics service and record what the shop sends
  2. Add two pairs of Trail Running Shoes to the cart
    - expect: exactly one add_to_cart event, with product trail-running-shoes, quantity 2, value 178 and currency EUR
