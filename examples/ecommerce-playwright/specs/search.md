# Search test plan

## Application Overview

Demo Shop sells outdoor gear. The search box in the header searches product names, descriptions and categories. Results can be sorted by relevance or price.

## Test Scenarios

### 1. Search

**Seed:** `tests/seed.spec.ts`

#### 1.1. finds a product by name

**File:** `tests/search.spec.ts`

**Steps:**
  1. Open the home page
  2. Type "socks" in the search box and press Enter
    - expect: the address shows /search?q=socks
    - expect: the summary reads "1 product for “socks”"
    - expect: the only result is "Merino Wool Socks (3-pack)"

#### 1.2. shows an empty state when nothing matches

**File:** `tests/search.spec.ts`

**Steps:**
  1. Open the home page
  2. Search for "unicorn"
    - expect: the summary reads "No products match “unicorn”."
    - expect: no product is listed

#### 1.3. sorts results by price

**File:** `tests/search.spec.ts`

**Steps:**
  1. Open the search results for "trail"
    - expect: the results are Trail Running Shoes, Trail Backpack 20 L, Trail Gaiters (relevance order)
  2. Choose the option labelled "Price: low to high" and press Sort
    - expect: the results are Trail Gaiters, Trail Backpack 20 L, Trail Running Shoes
