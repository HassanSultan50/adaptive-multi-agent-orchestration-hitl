// What a test checks, read from its TypeScript source.
//
// For every test (and every hook, helper function and fixture) the manifest lists its
// "meaning": the assertions with their matchers and expected values, the data it types or
// selects, the URLs it opens, the mocks it installs, and any skip, fixme or fail annotation.
// Locators are left out on purpose: when the shop's markup changes, an agent may fix a locator,
// but it may not change what a test expects. A human approves every change to the meaning.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let ts = null;
try {
  ts = require('typescript'); // pinned to 6.x in package.json: the tooling uses the classic compiler API
} catch {
  ts = null;
}

export const typescriptAvailable = () => Boolean(ts && typeof ts.createSourceFile === 'function');
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Matchers that act on a page or a locator. Their subject is a locator (the healer's to fix);
// the matcher, `.not` and the expected value are the human's.
const WEB_FIRST = new Set([
  'toBeAttached', 'toBeChecked', 'toBeDisabled', 'toBeEditable', 'toBeEmpty', 'toBeEnabled', 'toBeFocused',
  'toBeHidden', 'toBeInViewport', 'toBeVisible', 'toContainClass', 'toContainText', 'toHaveAccessibleDescription',
  'toHaveAccessibleErrorMessage', 'toHaveAccessibleName', 'toHaveAttribute', 'toHaveClass', 'toHaveCount',
  'toHaveCSS', 'toHaveId', 'toHaveJSProperty', 'toHaveRole', 'toHaveScreenshot', 'toHaveText', 'toHaveTitle',
  'toHaveURL', 'toHaveValue', 'toHaveValues', 'toMatchAriaSnapshot', 'toBeOK',
]);

// Calls whose arguments are test data or test setup: typed text, chosen options, opened URLs,
// mocked responses, scripts run in the page, saved sessions.
const INPUT_CALLS = new Set([
  'fill', 'type', 'pressSequentially', 'press', 'selectOption', 'setInputFiles', 'check', 'uncheck', 'setChecked',
  'goto', 'route', 'routeFromHAR', 'routeWebSocket', 'fulfill', 'abort', 'continue', 'fallback', 'storageState',
  'evaluate', 'evaluateHandle', '$eval', '$$eval', 'addInitScript', 'exposeFunction', 'exposeBinding', 'setContent',
  'setExtraHTTPHeaders', 'addCookies', 'clearCookies', 'setOffline', 'setGeolocation', 'grantPermissions',
  'emulateMedia', 'setViewportSize', 'dispatchEvent',
]);
// Calls that carry no test data: locators, data-free actions and waits (the healer's to adjust),
// reads, and language built-ins. In a spec file, any other call with arguments is a step with
// data, such as shop.search('socks') or mockReviews('trail-running-shoes'), and part of the meaning.
const NEUTRAL = new Set([
  'getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByAltText', 'getByTitle', 'getByTestId', 'locator',
  'frameLocator', 'filter', 'nth', 'first', 'last', 'and', 'or', 'contentFrame', 'owner',
  'click', 'dblclick', 'hover', 'focus', 'blur', 'tap', 'clear', 'scrollIntoViewIfNeeded', 'dragTo', 'waitFor', 'waitForURL',
  'waitForLoadState', 'waitForResponse', 'waitForRequest', 'waitForEvent', 'waitForFunction', 'waitForSelector',
  'waitForTimeout', 'reload', 'goBack', 'goForward', 'bringToFront', 'close', 'screenshot', 'highlight',
  'textContent', 'innerText', 'innerHTML', 'inputValue', 'getAttribute', 'isVisible', 'isHidden', 'isEnabled', 'isDisabled',
  'isChecked', 'isEditable', 'count', 'all', 'allTextContents', 'allInnerTexts', 'boundingBox', 'url', 'title', 'content',
  'request', 'response', 'postData', 'postDataJSON', 'headers', 'json', 'text', 'status', 'ok',
  'String', 'Number', 'Boolean', 'Array', 'Object', 'RegExp', 'Date', 'parse', 'stringify', 'map', 'find', 'findIndex',
  'some', 'every', 'forEach', 'reduce', 'includes', 'indexOf', 'join', 'split', 'slice', 'push', 'concat', 'keys',
  'values', 'entries', 'assign', 'from', 'trim', 'toLowerCase', 'toUpperCase', 'replace', 'replaceAll', 'startsWith',
  'endsWith', 'padStart', 'padEnd', 'toFixed', 'toString', 'then', 'catch', 'finally', 'resolve', 'race', 'log', 'warn', 'error',
]);
const ANNOTATIONS = new Set(['skip', 'fixme', 'fail', 'slow', 'only']);
const HOOKS = new Set(['beforeEach', 'afterEach', 'beforeAll', 'afterAll']);
const LOCATOR_CALL = /\.(getBy\w+|locator|frameLocator|filter|nth|first|last|and|or)\(/;

/**
 * @param {string} source TypeScript source text
 * @param {string} fileName used for parsing only
 * @returns {{ buckets: Record<string, { meaning: string[], meaningHash: string, bodyHash: string }> }}
 */
export function manifestOf(source, fileName = 'file.ts') {
  if (!typescriptAvailable()) throw new Error('typescript is not installed: run npm install');
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const isSpec = /\.(spec|setup)\.ts$/.test(fileName);
  const printer = ts.createPrinter({ removeComments: true });
  const print = (node) => printer.printNode(ts.EmitHint.Unspecified, node, sf).replace(/\s+/g, ' ').trim();
  const testNames = testIdentifiers(sf);
  const raw = new Map();
  const bucket = (key) => {
    if (!raw.has(key)) raw.set(key, { meaning: [], body: [] });
    return raw.get(key);
  };

  const parts = (expr) => {
    const out = [];
    let e = expr;
    while (ts.isPropertyAccessExpression(e)) {
      out.unshift(e.name.text);
      e = e.expression;
    }
    if (!ts.isIdentifier(e)) return null;
    out.unshift(e.text);
    return out;
  };
  const title = (arg) => (arg && ts.isStringLiteralLike(arg) ? arg.text : arg ? print(arg) : '?');
  const isFn = (n) => n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
  // Data is a value with literals in it and no code: `const pages = [...]`, not `base.extend({ ... })`.
  const isData = (n) => {
    let literal = false;
    let code = false;
    const walk = (c) => {
      if (isFn(c) || ts.isFunctionDeclaration(c) || ts.isMethodDeclaration(c)) code = true;
      else if (ts.isStringLiteralLike(c) || ts.isNumericLiteral(c) || ts.isRegularExpressionLiteral(c) || ts.isTemplateExpression(c)) literal = true;
      if (!code) ts.forEachChild(c, walk);
    };
    walk(n);
    return literal && !code;
  };

  // expect(subject)[.not].matcher(args), expect.soft(...), expect.poll(...)
  function expectation(call) {
    if (!ts.isPropertyAccessExpression(call.expression)) return null;
    const matcher = call.expression.name.text;
    let e = call.expression.expression;
    let negated = false;
    while (ts.isPropertyAccessExpression(e) && ['not', 'resolves', 'rejects'].includes(e.name.text)) {
      if (e.name.text === 'not') negated = !negated;
      e = e.expression;
    }
    if (!ts.isCallExpression(e)) return null;
    const p = parts(e.expression);
    if (!p || p[0] !== 'expect') return null;
    return { matcher, negated, kind: p.join('.'), subject: e };
  }

  function visit(node, scope, path) {
    if (ts.isCallExpression(node)) {
      const p = parts(node.expression);
      const fn = node.arguments.find(isFn);
      if (p && testNames.has(p[0])) {
        const rest = p.slice(1);
        const mods = rest.filter((x) => ANNOTATIONS.has(x));
        if (rest[0] === 'describe' && !rest.includes('configure')) {
          const inner = [...path, title(node.arguments[0])];
          const key = `${inner.join(' > ')} > (describe)`;
          const b = bucket(key);
          mods.forEach((m) => b.meaning.push(`annotation: describe.${m}`));
          node.arguments.slice(1).forEach((a) => (a === fn ? visit(fn.body, key, inner) : b.meaning.push(`details: ${print(a)}`)));
          return;
        }
        if ((rest.length === 0 || rest.every((x) => ANNOTATIONS.has(x))) && fn && node.arguments.length >= 2) {
          const key = [...path, title(node.arguments[0])].join(' > ');
          const b = bucket(key);
          mods.forEach((m) => b.meaning.push(`annotation: test.${m}`));
          node.arguments.slice(1).forEach((a) => a !== fn && b.meaning.push(`details: ${print(a)}`));
          b.body.push(print(fn));
          visit(fn.body, key, path);
          return;
        }
        if (HOOKS.has(rest[0]) && fn) {
          const key = `${path.join(' > ') || '(file)'} > (${rest[0]})`;
          bucket(key).body.push(print(fn));
          visit(fn.body, key, path);
          return;
        }
        if (rest[0] === 'step') {
          node.arguments.forEach((a) => (isFn(a) ? visit(a.body, scope, path) : null));
          return;
        }
        if (rest.length === 1 && ANNOTATIONS.has(rest[0])) {
          bucket(scope).meaning.push(`annotation: ${p.join('.')}(${node.arguments.map(print).join(', ')})`);
          return;
        }
        if (['use', 'setTimeout'].includes(rest[0]) || rest.includes('configure')) {
          bucket(scope).meaning.push(`setup: ${p.join('.')}(${node.arguments.map(print).join(', ')})`);
          return;
        }
      }
      const ex = expectation(node);
      if (ex) {
        const subject = WEB_FIRST.has(ex.matcher) ? '' : ex.subject.arguments.map(print).join(', ');
        bucket(scope).meaning.push(`expect: ${ex.kind}(${subject})${ex.negated ? '.not' : ''}.${ex.matcher}(${node.arguments.map(print).join(', ')})`);
        return;
      }
      if (ts.isPropertyAccessExpression(node.expression) && INPUT_CALLS.has(node.expression.name.text)) {
        bucket(scope).meaning.push(`input: ${node.expression.name.text}(${node.arguments.map(print).join(', ')})`);
        return;
      }
      const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text
        : ts.isIdentifier(node.expression) ? node.expression.text : null;
      if (isSpec && callee && node.arguments.length && !NEUTRAL.has(callee) && !(p && testNames.has(p[0]))) {
        bucket(scope).meaning.push(`call: ${callee}(${node.arguments.map(print).join(', ')})`);
        visit(node.expression, scope, path);
        return;
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const name = print(node.name);
      if (isFn(node.initializer)) {
        visit(node.initializer.body, scopeName(scope, name), path);
        return;
      }
      const text = print(node.initializer);
      if (isData(node.initializer) && !LOCATOR_CALL.test(text)) {
        bucket(scope).meaning.push(`data: ${name} = ${text}`);
        return;
      }
      // A module-level value such as `test = base.extend({...})` names a scope; inside a test it does not.
      visit(node.initializer, scope === '(file)' ? name : scope, path);
      return;
    }
    if (ts.isPropertyAssignment(node) && isFn(node.initializer)) {
      const key = scopeName(scope, print(node.name));
      bucket(key).body.push(print(node.initializer));
      visit(node.initializer.body, key, path);
      return;
    }
    if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      const key = scopeName(scope, node.name.text);
      bucket(key).body.push(print(node));
      visit(node.body, key, path);
      return;
    }
    if (ts.isClassDeclaration(node) && node.name) {
      for (const member of node.members) {
        const key = `${node.name.text}.${member.name ? print(member.name) : 'constructor'}`;
        bucket(key).body.push(print(member));
        ts.forEachChild(member, (c) => visit(c, key, path));
      }
      return;
    }
    if (ts.isImportDeclaration(node)) return;
    ts.forEachChild(node, (c) => visit(c, scope, path));
  }

  visit(sf, '(file)', []);

  const buckets = {};
  for (const [key, b] of raw) {
    if (!b.meaning.length && !b.body.length) continue;
    buckets[key] = { meaning: b.meaning, meaningHash: sha256(JSON.stringify(b.meaning)), bodyHash: sha256(b.body.join('\n')) };
  }
  return { buckets };
}

const scopeName = (scope, name) => (scope === '(file)' ? name : `${scope}.${name}`);

// Local names bound to Playwright's `test` (import { test }, import { test as setup }).
function testIdentifiers(sf) {
  const names = new Set();
  for (const st of sf.statements) {
    if (!ts.isImportDeclaration(st) || !st.importClause?.namedBindings) continue;
    const nb = st.importClause.namedBindings;
    if (!ts.isNamedImports(nb)) continue;
    for (const el of nb.elements) {
      const imported = (el.propertyName ?? el.name).text;
      if (imported === 'test') names.add(el.name.text);
    }
  }
  if (!names.size) names.add('test');
  return names;
}

/** Lines of the meaning that differ between two manifest buckets, for people to read. */
export function meaningDiff(before = [], after = []) {
  const removed = before.filter((l) => !after.includes(l)).map((l) => `- ${l}`);
  const added = after.filter((l) => !before.includes(l)).map((l) => `+ ${l}`);
  return [...removed, ...added];
}
