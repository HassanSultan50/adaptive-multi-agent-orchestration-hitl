# Checkout test plan

## Application Overview

Checkout asks for contact and shipping details and a delivery choice, then hands over to TestPay, a sandbox payment page in test mode. TestPay accepts only test card numbers: 4242 4242 4242 4242 succeeds, 4000 0000 0000 0002 is declined, 4000 0027 6000 3184 asks for 3-D Secure authentication. No real order and no real payment ever happen.

## Test Scenarios

### 1. Checkout

**Seed:** `tests/seed.spec.ts`

Every scenario starts with one pair of Trail Running Shoes (€89.00) in the cart, on the checkout page.

#### 1.1. pays with a test card and confirms the order

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Fill in the shipping details and click "Continue to payment"
    - expect: the payment page asks to "Pay €93.90"
  2. Pay with the succeeding test card
    - expect: the heading reads "Thank you! Your order is confirmed."
    - expect: the order number looks like DS-XXXXXX
    - expect: the total paid is €93.90
    - expect: the cart count is 0
    - expect: exactly one purchase event reaches analytics, with this order number, value 93.9 and currency EUR

#### 1.2. charges express delivery

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Fill in the shipping details, choose Express and continue to payment
    - expect: the payment page asks to "Pay €98.90"

#### 1.3. shows a decline for the declined test card

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Continue to payment and pay with the declined test card
    - expect: an alert reads "Your card was declined."
    - expect: the payment page still asks to "Pay €93.90"

#### 1.4. completes 3-D Secure authentication

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Continue to payment and pay with the authentication test card
    - expect: the heading reads "Authenticate your payment"
  2. Click "Complete authentication"
    - expect: the heading reads "Thank you! Your order is confirmed."

#### 1.5. keeps the order open when authentication fails

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Continue to payment and pay with the authentication test card
  2. Click "Fail authentication"
    - expect: an alert reads "Authentication failed. Try another card."
    - expect: the payment page asks to "Pay €93.90" again

#### 1.6. refuses card numbers that are not test cards

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Continue to payment and enter 1234 5678 9012 3456
    - expect: an alert reads "TestPay only accepts test card numbers in test mode."

#### 1.7. validates the shipping form

**File:** `tests/checkout.spec.ts`

**Steps:**
  1. Click "Continue to payment" with the form empty
    - expect: an alert lists "Check your details", "Enter your email address" and "Choose a country"
    - expect: the email field is marked invalid
