// Demo Shop: a small online shop built only for test automation.
// No real orders and no real payments. "TestPay" is a local sandbox page that accepts
// test card numbers only and never stores them. No dependencies: node demo-shop/server.mjs
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(readFileSync(path.join(here, 'catalog.json'), 'utf8'));
const files = {
  '/styles.css': ['text/css', readFileSync(path.join(here, 'public', 'styles.css'))],
  '/app.js': ['text/javascript', readFileSync(path.join(here, 'public', 'app.js'))],
};

const PORT = Number(process.env.PORT ?? 3100);
const HOST = process.env.HOST ?? '127.0.0.1';
const SECRET = process.env.SHOP_SECRET ?? randomBytes(32).toString('hex');
// Third-party services. The .invalid domains never resolve, so without a test's mock
// the shop shows its fallbacks; tests mock them with page.route().
const REVIEWS_URL = process.env.REVIEWS_URL ?? 'https://reviews.example.invalid/v1/products/';
const ANALYTICS_URL = process.env.ANALYTICS_URL ?? 'https://analytics.example.invalid/collect';

const products = new Map(catalog.products.map((p) => [p.slug, p]));
const sessions = new Map(); // sid -> { cart: Map(slug -> qty), coupon, touched }
const payments = new Map(); // payment id -> { sid, user, email, lines, totals, status }
const orders = new Map(); // order id -> { sid, user, email, lines, totals, date }

// ---------- helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const money = (cents) => `€${(cents / 100).toFixed(2)}`;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newId = (prefix, n = 6) => prefix + Array.from(randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');

function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      // ignore a malformed cookie
    }
  }
  return out;
}

function setCookie(res, name, value, maxAge) {
  const prev = res.getHeader('Set-Cookie') ?? [];
  const age = maxAge === undefined ? '' : `; Max-Age=${maxAge}`;
  res.setHeader('Set-Cookie', [...prev, `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${age}`]);
}

async function readForm(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 20_000) throw new Error('form too large');
    chunks.push(chunk);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

function redirect(res, location) {
  res.writeHead(303, { Location: location });
  res.end();
}

// A short message shown on the next page (kept in a cookie, so it needs no server session).
function flash(res, kind, text) {
  setCookie(res, 'flash', JSON.stringify({ kind, text }));
}

function takeFlash(req, res) {
  const raw = cookies(req).flash;
  if (!raw) return '';
  setCookie(res, 'flash', '', 0);
  try {
    const { kind, text } = JSON.parse(raw);
    const role = kind === 'error' ? 'alert' : 'status';
    return `<p class="flash ${kind === 'error' ? 'flash-error' : ''}" role="${role}">${esc(text)}</p>`;
  } catch {
    return '';
  }
}

function session(req, res, create) {
  const sid = cookies(req).sid;
  if (sid && sessions.has(sid)) return sessions.get(sid);
  if (!create) return null;
  const id = randomBytes(18).toString('base64url');
  const s = { id, cart: new Map(), coupon: null, touched: Date.now() };
  sessions.set(id, s);
  setCookie(res, 'sid', id);
  if (sessions.size > 5000) {
    const cutoff = Date.now() - 2 * 3600_000;
    for (const [k, v] of sessions) if (v.touched < cutoff) sessions.delete(k);
  }
  return s;
}

// Sign-in is a signed cookie, separate from the cart session, so a saved storageState
// signs a test in without sharing one cart between parallel tests.
const sign = (email) => createHmac('sha256', SECRET).update(email).digest('base64url');
function currentUser(req) {
  const raw = cookies(req).auth;
  if (!raw || !raw.includes('.')) return null;
  const [b64, mac] = raw.split('.');
  const email = Buffer.from(b64, 'base64url').toString();
  const good = Buffer.from(sign(email));
  const given = Buffer.from(mac);
  if (good.length !== given.length || !timingSafeEqual(good, given)) return null;
  return catalog.users.find((u) => u.email === email) ?? null;
}
const passwordOf = (u) => process.env[u.passwordEnv] ?? u.defaultPassword;

function totals(s, shippingMethod = 'standard') {
  const lines = [];
  for (const [slug, qty] of s?.cart ?? []) {
    const p = products.get(slug);
    if (p) lines.push({ slug, name: p.name, price: p.price, qty, total: p.price * qty });
  }
  const subtotal = lines.reduce((a, l) => a + l.total, 0);
  const c = s?.coupon ? catalog.coupons[s.coupon] : null;
  let discount = 0;
  if (c?.type === 'percent') discount = Math.round((subtotal * c.value) / 100);
  if (c?.type === 'amount' && subtotal >= (c.minSubtotal ?? 0)) discount = Math.min(c.value, subtotal);
  const after = subtotal - discount;
  const freeStandard = c?.type === 'shipping' || after >= catalog.shipping.freeFrom;
  const shipping = lines.length === 0 ? 0
    : shippingMethod === 'express' ? catalog.shipping.express
    : freeStandard ? 0 : catalog.shipping.standard;
  return { lines, subtotal, discount, shipping, freeStandard, total: after + shipping, count: lines.reduce((a, l) => a + l.qty, 0) };
}

function stockText(p) {
  if (p.stock === 0) return ['out', 'Out of stock'];
  if (p.stock <= 3) return ['low', `Only ${p.stock} left`];
  return ['in', 'In stock'];
}

// ---------- page layout ----------
function layout(req, res, { title, body, payment = false, analytics = null }) {
  const user = currentUser(req);
  const s = session(req, res, false);
  const count = totals(s).count;
  const q = new URL(req.url, 'http://x').searchParams.get('q') ?? '';
  const header = payment
    ? `<header class="testpay-header"><p class="testpay-brand">TestPay</p><p class="badge">Test mode</p></header>`
    : `<header class="site-header">
        <a class="logo" href="/">Demo Shop</a>
        <form class="search" role="search" action="/search" method="get">
          <label for="q" class="visually-hidden">Search products</label>
          <input id="q" name="q" type="search" placeholder="Search products" value="${esc(q)}">
          <button type="submit">Search</button>
        </form>
        <nav aria-label="Account and cart">
          ${user ? '<a href="/account">Account</a>' : '<a href="/login">Sign in</a>'}
          <a href="/cart" class="cart-link">Cart <span data-testid="cart-count">${count}</span><span class="visually-hidden"> items</span></a>
        </nav>
      </header>`;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)} | Demo Shop</title>
<link rel="stylesheet" href="/styles.css">
</head>
<body class="${payment ? 'testpay' : ''}">
<a class="skip-link" href="#main">Skip to content</a>
${header}
<p class="demo-banner">Demo shop for test automation. Orders and payments are not real.</p>
<main id="main">
${takeFlash(req, res)}
${body}
</main>
<footer class="site-footer"><p>Demo Shop is a test fixture. No real orders, payments or emails.</p></footer>
${analytics ? `<div hidden data-analytics="${esc(JSON.stringify(analytics))}"></div>` : ''}
<script>window.SHOP = ${JSON.stringify({ reviewsUrl: REVIEWS_URL, analyticsUrl: ANALYTICS_URL })};</script>
<script src="/app.js" defer></script>
</body>
</html>`;
  res.writeHead(res.statusCode || 200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

function card(p) {
  const [kind, text] = stockText(p);
  return `<li class="card" data-testid="product-card">
    <a href="/products/${p.slug}"><img src="/images/${p.slug}.svg" alt="" width="160" height="120"><span class="card-name">${esc(p.name)}</span></a>
    <p class="price">${money(p.price)}</p>
    ${kind === 'out' ? `<p class="badge badge-out">${text}</p>` : ''}
  </li>`;
}

function image(p) {
  const h = p.hue;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240" viewBox="0 0 320 240">
<rect width="320" height="240" fill="hsl(${h} 60% 88%)"/>
<rect x="0" y="170" width="320" height="70" fill="hsl(${h} 45% 75%)"/>
<circle cx="160" cy="110" r="62" fill="hsl(${h} 55% 42%)"/>
<rect x="128" y="96" width="64" height="28" rx="6" fill="hsl(${h} 60% 90%)"/>
</svg>`;
}

// ---------- pages ----------
function home(req, res) {
  const deal = products.get(catalog.dealOfTheDay);
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  const picks = [...products.values()].filter((p) => p.stock > 0).sort(() => Math.random() - 0.5).slice(0, 3);
  layout(req, res, {
    title: 'Home',
    body: `<h1>Gear for the trail</h1>
<section class="deal" aria-labelledby="deal-h">
  <h2 id="deal-h">Deal of the day</h2>
  <p><a href="/products/${deal.slug}">${esc(deal.name)}</a> for ${money(deal.price)}. <span data-testid="deal-countdown" data-ends="${midnight.toISOString()}">Ends at midnight</span></p>
</section>
<section aria-labelledby="all-h">
  <h2 id="all-h">All products</h2>
  <ul class="grid">${[...products.values()].map(card).join('')}</ul>
</section>
<section aria-labelledby="rec-h" data-testid="recommendations">
  <h2 id="rec-h">Recommended for you</h2>
  <ul class="grid">${picks.map(card).join('')}</ul>
</section>`,
  });
}

function search(req, res, url) {
  const q = (url.searchParams.get('q') ?? '').trim();
  const sort = url.searchParams.get('sort') ?? 'relevance';
  const needle = q.toLowerCase();
  let hits = needle
    ? [...products.values()].filter((p) => [p.name, p.description, p.category].some((t) => t.toLowerCase().includes(needle)))
    : [];
  if (sort === 'price-asc') hits = [...hits].sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') hits = [...hits].sort((a, b) => b.price - a.price);
  const summary = !q
    ? 'Type something to search.'
    : hits.length
      ? `${hits.length} ${hits.length === 1 ? 'product' : 'products'} for “${q}”`
      : `No products match “${q}”.`;
  const option = (v, label) => `<option value="${v}"${sort === v ? ' selected' : ''}>${label}</option>`;
  layout(req, res, {
    title: q ? `Search: ${q}` : 'Search',
    body: `<h1>Search results</h1>
<p data-testid="results-summary">${esc(summary)}</p>
${hits.length > 1 ? `<form class="sort" method="get" action="/search">
  <input type="hidden" name="q" value="${esc(q)}">
  <label for="sort">Sort by</label>
  <select id="sort" name="sort">${option('relevance', 'Relevance')}${option('price-asc', 'Price: low to high')}${option('price-desc', 'Price: high to low')}</select>
  <button type="submit">Sort</button>
</form>` : ''}
<ul class="grid results">${hits.map(card).join('')}</ul>`,
  });
}

function product(req, res, p) {
  const [kind, text] = stockText(p);
  const buy = p.stock > 0
    ? `<form class="buy" method="post" action="/cart/add">
        <input type="hidden" name="slug" value="${p.slug}">
        <label for="qty">Quantity</label>
        <input id="qty" name="quantity" type="number" min="1" value="1" inputmode="numeric">
        <button type="submit">Add to cart</button>
      </form>`
    : `<button type="button" disabled>Add to cart</button>
      <form class="notify" method="post" action="/notify" novalidate>
        <input type="hidden" name="slug" value="${p.slug}">
        <label for="notify-email">Email me when it is back</label>
        <input id="notify-email" name="email" type="email" autocomplete="email">
        <button type="submit">Notify me</button>
      </form>`;
  layout(req, res, {
    title: p.name,
    body: `<nav aria-label="Breadcrumb" class="crumbs"><a href="/">Home</a> / <a href="/search?q=${encodeURIComponent(p.category)}">${esc(p.category)}</a></nav>
<article class="product">
  <img src="/images/${p.slug}.svg" alt="${esc(p.name)}" width="320" height="240">
  <div>
    <h1>${esc(p.name)}</h1>
    <p class="price" data-testid="price">${money(p.price)}</p>
    <p class="stock stock-${kind}" data-testid="stock">${text}</p>
    <p>${esc(p.description)}</p>
    ${buy}
  </div>
</article>
<section class="reviews" aria-labelledby="reviews-h">
  <h2 id="reviews-h">Reviews</h2>
  <div data-testid="reviews" data-product="${p.slug}" aria-live="polite"><p>Loading reviews…</p></div>
</section>`,
  });
}

function cartPage(req, res, url) {
  const s = session(req, res, false);
  const t = totals(s);
  const added = url.searchParams.get('added');
  const addedQty = Number(url.searchParams.get('qty') ?? 1);
  const p = added && products.get(added);
  const analytics = p ? { event: 'add_to_cart', product: p.slug, quantity: addedQty, value: (p.price * addedQty) / 100, currency: catalog.currency } : null;
  if (!t.lines.length) {
    layout(req, res, { title: 'Cart', body: `<h1>Your cart</h1><p data-testid="cart-empty">Your cart is empty.</p><p><a href="/">Continue shopping</a></p>` });
    return;
  }
  const c = s.coupon ? catalog.coupons[s.coupon] : null;
  const rows = t.lines.map((l) => `<tr data-testid="cart-line">
      <th scope="row"><a href="/products/${l.slug}">${esc(l.name)}</a></th>
      <td>${money(l.price)}</td>
      <td><form class="qty-form" method="post" action="/cart/update">
        <input type="hidden" name="slug" value="${l.slug}">
        <label for="qty-${l.slug}" class="visually-hidden">Quantity for ${esc(l.name)}</label>
        <input id="qty-${l.slug}" name="quantity" type="number" min="1" value="${l.qty}" inputmode="numeric">
        <button type="submit">Update</button>
      </form></td>
      <td data-testid="line-total">${money(l.total)}</td>
      <td><form method="post" action="/cart/remove"><input type="hidden" name="slug" value="${l.slug}"><button type="submit" aria-label="Remove ${esc(l.name)}">Remove</button></form></td>
    </tr>`).join('');
  layout(req, res, {
    title: 'Cart',
    analytics,
    body: `<h1>Your cart</h1>
<div class="table-wrap"><table class="cart">
  <caption class="visually-hidden">Items in your cart</caption>
  <thead><tr><th scope="col">Product</th><th scope="col">Price</th><th scope="col">Quantity</th><th scope="col">Total</th><th scope="col"><span class="visually-hidden">Actions</span></th></tr></thead>
  <tbody>${rows}</tbody>
</table></div>
<section class="summary" aria-labelledby="summary-h">
  <h2 id="summary-h">Order summary</h2>
  <dl>
    <div><dt>Subtotal</dt><dd data-testid="subtotal">${money(t.subtotal)}</dd></div>
    ${t.discount ? `<div><dt>Discount (${esc(s.coupon)})</dt><dd data-testid="discount">-${money(t.discount)}</dd></div>` : ''}
    <div><dt>Shipping</dt><dd data-testid="shipping">${t.shipping ? money(t.shipping) : 'Free'}</dd></div>
    <div class="grand"><dt>Total</dt><dd data-testid="total">${money(t.total)}</dd></div>
  </dl>
  ${c ? `<p data-testid="coupon-applied">Coupon ${esc(s.coupon)}: ${esc(c.label)}</p>
  <form method="post" action="/cart/coupon/remove"><button type="submit">Remove coupon</button></form>` : `<form class="coupon" method="post" action="/cart/coupon">
    <label for="coupon">Coupon code</label>
    <input id="coupon" name="code" autocomplete="off">
    <button type="submit">Apply coupon</button>
  </form>`}
  <p><a class="button" href="/checkout">Go to checkout</a></p>
</section>`,
  });
}

const COUNTRIES = [['DE', 'Germany'], ['ES', 'Spain'], ['FR', 'France'], ['IT', 'Italy'], ['NL', 'Netherlands'], ['SE', 'Sweden']];
const FIELD_ERRORS = {
  email: 'Enter your email address', emailFormat: 'Enter a valid email address', name: 'Enter your full name',
  address: 'Enter your street address', city: 'Enter your city', postcode: 'Enter your postcode', country: 'Choose a country',
};

function checkoutPage(req, res, values = {}, errors = {}) {
  const s = session(req, res, false);
  const t = totals(s);
  if (!t.lines.length) return redirect(res, '/cart');
  const user = currentUser(req);
  const v = { email: user?.email ?? '', shipping: 'standard', ...values };
  const field = (id, label, auto, type = 'text') => `<div class="field">
      <label for="${id}">${label}</label>
      <input id="${id}" name="${id}" type="${type}" autocomplete="${auto}" value="${esc(v[id] ?? '')}"${errors[id] ? ` aria-invalid="true" aria-describedby="${id}-error"` : ''}>
      ${errors[id] ? `<p class="field-error" id="${id}-error">${esc(errors[id])}</p>` : ''}
    </div>`;
  const list = Object.entries(errors);
  if (list.length) res.statusCode = 422;
  layout(req, res, {
    title: 'Checkout',
    body: `<h1>Checkout</h1>
${list.length ? `<div class="error-summary" role="alert"><h2>Check your details</h2><ul>${list.map(([k, m]) => `<li><a href="#${k}">${esc(m)}</a></li>`).join('')}</ul></div>` : ''}
<form class="checkout" method="post" action="/checkout" novalidate>
  <fieldset><legend>Contact</legend>${field('email', 'Email', 'email', 'email')}</fieldset>
  <fieldset><legend>Shipping address</legend>
    ${field('name', 'Full name', 'name')}
    ${field('address', 'Street address', 'street-address')}
    ${field('city', 'City', 'address-level2')}
    ${field('postcode', 'Postcode', 'postal-code')}
    <div class="field">
      <label for="country">Country</label>
      <select id="country" name="country" autocomplete="country"${errors.country ? ' aria-invalid="true" aria-describedby="country-error"' : ''}>
        <option value="">Choose a country</option>
        ${COUNTRIES.map(([code, name]) => `<option value="${code}"${v.country === code ? ' selected' : ''}>${name}</option>`).join('')}
      </select>
      ${errors.country ? `<p class="field-error" id="country-error">${esc(errors.country)}</p>` : ''}
    </div>
  </fieldset>
  <fieldset><legend>Delivery</legend>
    <div class="choice"><input type="radio" id="ship-standard" name="shipping" value="standard"${v.shipping !== 'express' ? ' checked' : ''}><label for="ship-standard">Standard, 3 to 5 days: ${t.freeStandard ? 'free' : money(catalog.shipping.standard)}</label></div>
    <div class="choice"><input type="radio" id="ship-express" name="shipping" value="express"${v.shipping === 'express' ? ' checked' : ''}><label for="ship-express">Express, next day: ${money(catalog.shipping.express)}</label></div>
  </fieldset>
  <button type="submit">Continue to payment</button>
</form>
<aside class="summary" aria-labelledby="order-h"><h2 id="order-h">Your order</h2>
  <ul>${t.lines.map((l) => `<li>${esc(l.name)} × ${l.qty}: ${money(l.total)}</li>`).join('')}</ul>
  <p>Total before delivery: <span data-testid="checkout-subtotal">${money(t.subtotal - t.discount)}</span></p>
</aside>`,
  });
}

async function checkoutSubmit(req, res) {
  const f = await readForm(req);
  const errors = {};
  if (!f.email?.trim()) errors.email = FIELD_ERRORS.email;
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = FIELD_ERRORS.emailFormat;
  for (const k of ['name', 'address', 'city', 'postcode']) if (!f[k]?.trim()) errors[k] = FIELD_ERRORS[k];
  if (!COUNTRIES.some(([code]) => code === f.country)) errors.country = FIELD_ERRORS.country;
  if (Object.keys(errors).length) return checkoutPage(req, res, f, errors);
  const s = session(req, res, false);
  const t = totals(s, f.shipping === 'express' ? 'express' : 'standard');
  if (!t.lines.length) return redirect(res, '/cart');
  const id = newId('pay_', 12);
  payments.set(id, { sid: s.id, user: currentUser(req)?.email ?? null, email: f.email.trim(), lines: t.lines, totals: t, status: 'open' });
  redirect(res, `/sandbox-pay/${id}`);
}

function payPage(req, res, id, pay, error = '') {
  if (error) res.statusCode = 402;
  layout(req, res, {
    title: 'TestPay',
    payment: true,
    body: `<h1>Pay ${money(pay.totals.total)}</h1>
<p>To Demo Shop. <strong>Test mode:</strong> only test card numbers work and no money moves.</p>
${error ? `<p class="flash flash-error" role="alert">${esc(error)}</p>` : ''}
<form class="pay" method="post" action="/sandbox-pay/${id}">
  <div class="field"><label for="card">Card number</label><input id="card" name="card" inputmode="numeric" autocomplete="cc-number"></div>
  <div class="field"><label for="exp">Expiry date (MM/YY)</label><input id="exp" name="exp" autocomplete="cc-exp"></div>
  <div class="field"><label for="cvc">Security code</label><input id="cvc" name="cvc" inputmode="numeric" autocomplete="cc-csc"></div>
  <div class="field"><label for="cardname">Name on card</label><input id="cardname" name="cardname" autocomplete="cc-name"></div>
  <button type="submit">Pay ${money(pay.totals.total)}</button>
</form>
<p><a href="/checkout">Cancel and return to the shop</a></p>`,
  });
}

function placeOrder(req, res, pay) {
  const id = newId('DS-', 6);
  orders.set(id, { sid: pay.sid, user: pay.user, email: pay.email, lines: pay.lines, totals: pay.totals, date: new Date().toISOString().slice(0, 10) });
  pay.status = 'paid';
  const s = sessions.get(pay.sid);
  if (s) { s.cart.clear(); s.coupon = null; }
  redirect(res, `/orders/${id}`);
}

async function paySubmit(req, res, id, pay) {
  const f = await readForm(req);
  const number = (f.card ?? '').replace(/[\s-]/g, '');
  if (!number) return payPage(req, res, id, pay, 'Enter the card number.');
  const outcome = catalog.testCards[number];
  if (!outcome) return payPage(req, res, id, pay, 'TestPay only accepts test card numbers in test mode.');
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test((f.exp ?? '').trim())) return payPage(req, res, id, pay, 'Enter the expiry date as MM/YY.');
  if (!/^\d{3,4}$/.test((f.cvc ?? '').trim())) return payPage(req, res, id, pay, 'Enter the 3 or 4 digit security code.');
  if (outcome === 'declined') return payPage(req, res, id, pay, 'Your card was declined.');
  if (outcome === 'requires_authentication') { pay.status = 'authenticating'; return redirect(res, `/sandbox-pay/${id}/authenticate`); }
  placeOrder(req, res, pay);
}

function authPage(req, res, id, pay) {
  layout(req, res, {
    title: 'Authenticate payment',
    payment: true,
    body: `<h1>Authenticate your payment</h1>
<p>Your bank wants to confirm it is you before paying ${money(pay.totals.total)}. This is a test page: choose the outcome.</p>
<form method="post" action="/sandbox-pay/${id}/authenticate" class="auth-choice">
  <button type="submit" name="outcome" value="complete">Complete authentication</button>
  <button type="submit" name="outcome" value="fail" class="secondary">Fail authentication</button>
</form>`,
  });
}

function orderPage(req, res, id, o) {
  layout(req, res, {
    title: 'Order confirmed',
    analytics: { event: 'purchase', order: id, value: o.totals.total / 100, currency: catalog.currency },
    body: `<h1>Thank you! Your order is confirmed.</h1>
<p>Order number <strong data-testid="order-number">${esc(id)}</strong></p>
<p>A confirmation would go to ${esc(o.email)}. This is a demo shop, so no email is sent.</p>
<ul class="order-lines">${o.lines.map((l) => `<li>${esc(l.name)} × ${l.qty}: ${money(l.total)}</li>`).join('')}</ul>
<p>Total paid <span data-testid="order-total">${money(o.totals.total)}</span></p>
<p><a href="/">Continue shopping</a></p>`,
  });
}

function loginPage(req, res, next = '/account', error = '') {
  if (error) res.statusCode = 401;
  layout(req, res, {
    title: 'Sign in',
    body: `<h1>Sign in</h1>
${error ? `<p class="flash flash-error" role="alert">${esc(error)}</p>` : ''}
<form class="login" method="post" action="/login">
  <input type="hidden" name="next" value="${esc(next)}">
  <div class="field"><label for="login-email">Email</label><input id="login-email" name="email" type="email" autocomplete="username"></div>
  <div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password"></div>
  <button type="submit">Sign in</button>
</form>
<p>Demo account: shopper@example.test (the password is in the example's README).</p>`,
  });
}

function accountPage(req, res, user) {
  const mine = [...orders.entries()].filter(([, o]) => o.user === user.email)
    .map(([id, o]) => ({ id, date: o.date, status: 'Paid', total: o.totals.total }));
  const all = [...mine.reverse(), ...(catalog.pastOrders[user.email] ?? [])];
  layout(req, res, {
    title: 'Your account',
    body: `<h1>Your account</h1>
<p data-testid="signed-in-as">Signed in as ${esc(user.email)}</p>
<h2>Your orders</h2>
<div class="table-wrap"><table class="orders">
  <caption class="visually-hidden">Your orders</caption>
  <thead><tr><th scope="col">Order</th><th scope="col">Date</th><th scope="col">Status</th><th scope="col">Total</th></tr></thead>
  <tbody>${all.map((o) => `<tr data-testid="order-row"><th scope="row">${esc(o.id)}</th><td>${o.date}</td><td>${o.status}</td><td>${money(o.total)}</td></tr>`).join('')}</tbody>
</table></div>
<form method="post" action="/logout"><button type="submit">Sign out</button></form>`,
  });
}

function notFound(req, res) {
  res.statusCode = 404;
  layout(req, res, { title: 'Not found', body: '<h1>Page not found</h1><p><a href="/">Back to the shop</a></p>' });
}

const safeNext = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/account');
const qtyOf = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(v) : NaN);

// ---------- routes ----------
async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
  const p = url.pathname;
  const post = req.method === 'POST';

  if (p === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  if (files[p]) { res.writeHead(200, { 'Content-Type': `${files[p][0]}; charset=utf-8` }); return res.end(files[p][1]); }
  const img = p.match(/^\/images\/([a-z0-9-]+)\.svg$/);
  if (img && products.has(img[1])) { res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return res.end(image(products.get(img[1]))); }

  if (p === '/' && !post) return home(req, res);
  if (p === '/search' && !post) return search(req, res, url);
  const prod = p.match(/^\/products\/([a-z0-9-]+)$/);
  if (prod && !post) return products.has(prod[1]) ? product(req, res, products.get(prod[1])) : notFound(req, res);

  if (p === '/cart' && !post) return cartPage(req, res, url);
  if (p === '/cart/add' && post) {
    const f = await readForm(req);
    const item = products.get(f.slug);
    if (!item) return notFound(req, res);
    const qty = qtyOf(f.quantity);
    const s = session(req, res, true);
    const inCart = s.cart.get(item.slug) ?? 0;
    if (!(qty >= 1)) { flash(res, 'error', 'Enter a quantity of 1 or more.'); return redirect(res, `/products/${item.slug}`); }
    if (inCart + qty > item.stock) { flash(res, 'error', `Only ${item.stock} left in stock.`); return redirect(res, `/products/${item.slug}`); }
    s.cart.set(item.slug, inCart + qty);
    s.touched = Date.now();
    flash(res, 'ok', `Added ${item.name} to your cart.`);
    return redirect(res, `/cart?added=${item.slug}&qty=${qty}`);
  }
  if (p === '/cart/update' && post) {
    const f = await readForm(req);
    const s = session(req, res, false);
    const item = products.get(f.slug);
    const qty = qtyOf(f.quantity);
    if (s && item && s.cart.has(item.slug)) {
      if (!(qty >= 1)) flash(res, 'error', 'Enter a quantity of 1 or more.');
      else if (qty > item.stock) flash(res, 'error', `Only ${item.stock} left in stock.`);
      else { s.cart.set(item.slug, qty); flash(res, 'ok', `Updated ${item.name}.`); }
    }
    return redirect(res, '/cart');
  }
  if (p === '/cart/remove' && post) {
    const f = await readForm(req);
    const s = session(req, res, false);
    const item = products.get(f.slug);
    if (s && item && s.cart.delete(item.slug)) flash(res, 'ok', `Removed ${item.name}.`);
    return redirect(res, '/cart');
  }
  if (p === '/cart/coupon' && post) {
    const f = await readForm(req);
    const s = session(req, res, false);
    const code = (f.code ?? '').trim().toUpperCase();
    const c = catalog.coupons[code];
    const t = totals(s);
    if (!s || !t.lines.length) return redirect(res, '/cart');
    if (!code) flash(res, 'error', 'Enter a coupon code.');
    else if (!c) flash(res, 'error', 'Unknown coupon code.');
    else if (c.expired) flash(res, 'error', 'This coupon has expired.');
    else if (c.minSubtotal && t.subtotal < c.minSubtotal) flash(res, 'error', `${code} needs a subtotal of ${money(c.minSubtotal)} or more.`);
    else { s.coupon = code; flash(res, 'ok', `Coupon ${code} applied: ${c.label}.`); }
    return redirect(res, '/cart');
  }
  if (p === '/cart/coupon/remove' && post) {
    const s = session(req, res, false);
    if (s?.coupon) { s.coupon = null; flash(res, 'ok', 'Coupon removed.'); }
    return redirect(res, '/cart');
  }

  if (p === '/checkout') return post ? checkoutSubmit(req, res) : checkoutPage(req, res);
  const pay = p.match(/^\/sandbox-pay\/([A-Za-z0-9_]+)(\/authenticate)?$/);
  if (pay) {
    const rec = payments.get(pay[1]);
    const s = session(req, res, false);
    if (!rec || !s || rec.sid !== s.id || rec.status === 'paid') return notFound(req, res);
    if (pay[2]) {
      if (!post) return rec.status === 'authenticating' ? authPage(req, res, pay[1], rec) : redirect(res, `/sandbox-pay/${pay[1]}`);
      const f = await readForm(req);
      if (rec.status === 'authenticating' && f.outcome === 'complete') return placeOrder(req, res, rec);
      rec.status = 'open';
      return payPage(req, res, pay[1], rec, 'Authentication failed. Try another card.');
    }
    return post ? paySubmit(req, res, pay[1], rec) : payPage(req, res, pay[1], rec);
  }
  const ord = p.match(/^\/orders\/(DS-[A-Z0-9]+)$/);
  if (ord && !post) {
    const o = orders.get(ord[1]);
    const s = session(req, res, false);
    const user = currentUser(req);
    if (!o || !((s && o.sid === s.id) || (user && o.user === user.email))) return notFound(req, res);
    return orderPage(req, res, ord[1], o);
  }

  if (p === '/login') {
    if (!post) return loginPage(req, res, safeNext(url.searchParams.get('next')));
    const f = await readForm(req);
    const user = catalog.users.find((u) => u.email === (f.email ?? '').trim().toLowerCase());
    if (!user || passwordOf(user) !== f.password) return loginPage(req, res, safeNext(f.next), 'Wrong email or password.');
    setCookie(res, 'auth', `${Buffer.from(user.email).toString('base64url')}.${sign(user.email)}`);
    return redirect(res, safeNext(f.next));
  }
  if (p === '/logout' && post) {
    setCookie(res, 'auth', '', 0);
    flash(res, 'ok', 'You are signed out.');
    return redirect(res, '/');
  }
  if (p === '/account' && !post) {
    const user = currentUser(req);
    return user ? accountPage(req, res, user) : redirect(res, '/login?next=/account');
  }
  if (p === '/notify' && post) {
    const f = await readForm(req);
    const item = products.get(f.slug);
    if (!item) return notFound(req, res);
    const email = (f.email ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) flash(res, 'error', 'Enter a valid email address.');
    else flash(res, 'ok', `We will email ${email} when ${item.name} is back in stock.`);
    return redirect(res, `/products/${item.slug}`);
  }
  return notFound(req, res);
}

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Server error');
  });
});
server.listen(PORT, HOST, () => console.log(`Demo Shop on http://${HOST}:${PORT}`));
