# Account test plan

## Application Overview

Shoppers sign in with email and password. The account page shows who is signed in and the order history. A signed-in shopper gets the checkout email filled in. Tests that need a signed-in shopper reuse a session saved once by the setup project (storageState).

## Test Scenarios

### 1. Signing in once (setup project)

**Seed:** `tests/seed.spec.ts`

#### 1.1. sign in as the demo shopper

**File:** `tests/auth.setup.ts`

**Steps:**
  1. Open the sign-in page and sign in with the demo account
    - expect: the heading reads "Your account"
  2. Save the session to playwright/.auth/shopper.json

### 2. Signed-in shopper

**Seed:** `tests/seed.spec.ts`

#### 2.1. sees the account page and past orders

**File:** `tests/account.spec.ts`

**Steps:**
  1. Open the account page with the saved session
    - expect: the heading reads "Your account"
    - expect: "Signed in as shopper@example.test"
    - expect: order DS-1001 is listed as Delivered

#### 2.2. gets the checkout email filled in

**File:** `tests/account.spec.ts`

**Steps:**
  1. Add one pack of Merino Wool Socks to the cart and open checkout
    - expect: the email field holds shopper@example.test

#### 2.3. signs out

**File:** `tests/account.spec.ts`

**Steps:**
  1. Open the account page and click "Sign out"
    - expect: the message reads "You are signed out."
    - expect: the header offers "Sign in"

### 3. Signing in

**Seed:** `tests/seed.spec.ts`

#### 3.1. rejects a wrong password

**File:** `tests/account.spec.ts`

**Steps:**
  1. Sign in with the demo email and a wrong password
    - expect: an alert reads "Wrong email or password."

#### 3.2. sends a signed-out shopper to sign in

**File:** `tests/account.spec.ts`

**Steps:**
  1. Open the account page without a session
    - expect: the address is /login?next=/account
    - expect: the heading reads "Sign in"
