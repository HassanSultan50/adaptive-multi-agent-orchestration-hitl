// Flaky-pattern lint: the deterministic check that runs before the reviewer agent and before
// any approval. `node hitl/lint.mjs [files...]` prints findings and exits 1 on any error.
//
// To allow one finding on purpose, put `// hitl-lint-allow <rule>: <reason>` on the line above.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CONFIG, abs, isData, isTestSource, listFiles, needsPlan, planOf } from './state.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const WEB_FIRST_HINT = {
  isVisible: 'toBeVisible()', isHidden: 'toBeHidden()', isEnabled: 'toBeEnabled()', isDisabled: 'toBeDisabled()',
  isChecked: 'toBeChecked()', textContent: 'toHaveText()', innerText: 'toHaveText()', inputValue: 'toHaveValue()',
  count: 'toHaveCount()', getAttribute: 'toHaveAttribute()', isEditable: 'toBeEditable()',
};
const ASYNC_MATCHERS = /^(toBe(Attached|Checked|Disabled|Editable|Empty|Enabled|Focused|Hidden|InViewport|Visible|OK)|toContain(Class|Text)|toHave(Accessible\w+|Attribute|Class|Count|CSS|Id|JSProperty|Role|Screenshot|Text|Title|URL|Value|Values)|toMatchAriaSnapshot|toPass)$/;

const luhn = (digits) => {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0;
};

/** @returns {{ file: string, line: number, severity: 'error'|'warning', rule: string, message: string }[]} */
export function lintSource(source, file) {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lines = source.split('\n');
  const findings = [];
  const isSupport = file.startsWith(`${CONFIG.supportDir}/`);
  const add = (node, severity, rule, message) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const allow = [lines[line - 2] ?? '', lines[line - 1] ?? ''].some((l) => new RegExp(`hitl-lint-allow\\s+${rule}\\b\\s*:\\s*\\S`).test(l));
    if (!allow) findings.push({ file, line, severity, rule, message });
  };
  const name = (call) => (ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : ts.isIdentifier(call.expression) ? call.expression.text : '');
  const firstString = (call) => (call.arguments[0] && ts.isStringLiteralLike(call.arguments[0]) ? call.arguments[0].text : null);

  if (needsPlan(file)) {
    const plan = planOf(source);
    if (!plan) findings.push({ file, line: 1, severity: 'error', rule: 'spec-header', message: 'start the file with "// spec: specs/<plan>.md" naming the approved plan it implements' });
    else if (!fs.existsSync(abs(plan))) findings.push({ file, line: 1, severity: 'error', rule: 'spec-header', message: `plan ${plan} does not exist` });
  }

  // Tests take `test` from the shared fixtures, so every test gets the network blocking and the mocks.
  if (/\.(spec|setup)\.ts$/.test(file)) {
    for (const st of sf.statements) {
      if (!ts.isImportDeclaration(st) || st.moduleSpecifier.text !== '@playwright/test') continue;
      const names = st.importClause?.namedBindings && ts.isNamedImports(st.importClause.namedBindings)
        ? st.importClause.namedBindings.elements.map((e) => (e.propertyName ?? e.name).text) : [];
      if (names.includes('test')) add(st, 'error', 'fixtures-import', `import test and expect from ${CONFIG.supportDir}/fixtures.ts (relative path), not from @playwright/test, so outside calls stay blocked and the mocks are available`);
    }
  }

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const n = name(node);
      const text = node.expression.getText(sf);
      if (n === 'waitForTimeout' || (n === 'setTimeout' && !isSupport)) {
        add(node, 'error', 'hard-wait', 'a fixed sleep makes tests slow and flaky; wait for a state with a web-first assertion instead');
      }
      if (['locator', '$', '$$', 'waitForSelector'].includes(n)) {
        const sel = firstString(node);
        if (sel !== null) {
          if (/^(xpath=|\/\/|\(\/\/)/.test(sel)) add(node, 'error', 'css-or-xpath', `XPath "${sel}" breaks when the markup moves; use getByRole, getByLabel, getByText or getByTestId`);
          else if (/\[data-testid/.test(sel)) add(node, 'warning', 'css-or-xpath', `use getByTestId() instead of "${sel}"`);
          else if (/[.#>~+]|:nth|\[class/.test(sel)) add(node, 'error', 'css-or-xpath', `CSS selector "${sel}" ties the test to styling; use getByRole, getByLabel, getByText or getByTestId`);
        }
      }
      if (n === 'pause') add(node, 'error', 'page-pause', 'page.pause() stops an unattended run');
      if (/\.only$/.test(text)) add(node, 'error', 'focused-test', '.only would silently skip the rest of the suite');
      if (/^\w+(\.describe)?\.(skip|fixme|fail)$/.test(text)) {
        const first = node.arguments[0];
        const declaration = node.arguments.length >= 2 && ts.isStringLiteralLike(first);
        if (node.arguments.length === 0 || declaration || first.kind === ts.SyntaxKind.TrueKeyword) {
          add(node, 'error', 'unconditional-skip', 'an unconditional skip, fixme or fail hides a test; a human decides that, with a reason');
        }
      }
      if (n === 'goto') {
        const url = firstString(node) ?? (node.arguments[0] && ts.isNoSubstitutionTemplateLiteral(node.arguments[0]) ? node.arguments[0].text : null);
        const host = url && /^https?:\/\//.test(url) ? new URL(url).hostname : null;
        if (host && !CONFIG.allowedTargets.includes(host)) add(node, 'error', 'external-url', `goto("${url}") leaves the shop under test; use a path and baseURL`);
      }
      if (n === 'expect' && isSupport) add(node, 'error', 'assertion-in-support', 'assertions live in spec files, where the approval gate can see them');
      if (n === 'expect' && node.arguments[0]) {
        const subject = node.arguments[0];
        if (ts.isAwaitExpression(subject) && ts.isCallExpression(subject.expression)) {
          const inner = name(subject.expression);
          if (WEB_FIRST_HINT[inner]) add(node, 'error', 'not-web-first', `expect(await ...${inner}()) checks once and does not wait; use expect(locator).${WEB_FIRST_HINT[inner]}`);
        }
      }
      // An async matcher without await does not wait and can pass after the test ended.
      const chain = ts.isPropertyAccessExpression(node.expression) ? node.expression.expression.getText(sf).replace(/\s+/g, '') : '';
      const asyncMatcher = ts.isPropertyAccessExpression(node.expression)
        && ((ASYNC_MATCHERS.test(node.expression.name.text) && /^expect(\.soft)?\(/.test(chain)) || /^expect\.poll\(/.test(chain));
      if (asyncMatcher) {
        let parent = node.parent;
        while (parent && ts.isParenthesizedExpression(parent)) parent = parent.parent;
        const awaited = parent && (ts.isAwaitExpression(parent) || ts.isReturnStatement(parent) || ts.isArrayLiteralExpression(parent) || ts.isArrowFunction(parent));
        if (!awaited) add(node, 'error', 'missing-await', `await this ${node.expression.name.text}(): web-first assertions are asynchronous`);
      }
      for (const arg of node.arguments) {
        if (ts.isObjectLiteralExpression(arg)) {
          for (const p of arg.properties) {
            if (ts.isPropertyAssignment(p) && p.name.getText(sf) === 'force' && p.initializer.kind === ts.SyntaxKind.TrueKeyword) {
              add(p, 'warning', 'force-action', '{ force: true } skips the checks a user would hit; fix the cause instead');
            }
          }
        }
      }
    }
    if (ts.isStringLiteralLike(node)) {
      if (node.text === 'networkidle') add(node, 'error', 'networkidle', '"networkidle" waits on background traffic and is discouraged; wait for what the user sees');
      for (const m of node.text.matchAll(/\b\d(?:[ -]?\d){12,18}\b/g)) {
        const digits = m[0].replace(/\D/g, '');
        if (luhn(digits) && !CONFIG.allowedTestCards.includes(digits)) add(node, 'error', 'real-card-number', 'a card-like number that is not an allowed test card; use the provider\'s test cards only');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return findings;
}

export function lintFiles(files) {
  const list = files ?? [...listFiles().tests, ...listFiles().data];
  return list.filter((f) => (isTestSource(f) || isData(f)) && fs.existsSync(abs(f))).flatMap((f) => lintSource(fs.readFileSync(abs(f), 'utf8'), f));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const findings = lintFiles(args.length ? args : undefined);
  for (const f of findings) console.log(`${f.file}:${f.line}  ${f.severity.padEnd(7)}  ${f.rule.padEnd(20)}  ${f.message}`);
  const errors = findings.filter((f) => f.severity === 'error').length;
  console.log(findings.length ? `\n${errors} error(s), ${findings.length - errors} warning(s)` : 'lint: no flaky patterns found');
  process.exit(errors ? 1 : 0);
}
