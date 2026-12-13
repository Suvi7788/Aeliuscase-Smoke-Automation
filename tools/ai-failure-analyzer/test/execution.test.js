'use strict';

// Unit tests for lib/execution.js, using console output in the shape Playwright 1.57 prints it
// (captured from real runs of the fixture project; paths shortened).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { tempDir } = require('./helpers');
const { diagnoseExecution, extractGlobalErrors, readConfigHooks, scrubPaths } = require('../lib/execution');

const ESC = '\u001b';
const SETUP_TIMEOUT = [
  'TimeoutError: page.waitForURL: Timeout 30000ms exceeded.',
  '=========================== logs ===========================',
  'waiting for navigation until "load"',
  '============================================================',
  '',
  '   at ..\\tests\\setup\\global-setup.js:33',
  '',
  '  31 |',
  '  32 |   await loginPage.login(username, password);',
  '> 33 |   await page.waitForURL(/dashboard/);',
  '     |              ^',
  '  34 |',
  '    at globalSetup (C:\\Work\\proj\\tests\\setup\\global-setup.js:33:14)',
  '',
  `${ESC}[1A${ESC}[2K`,
].join('\n');

function project() {
  const dir = tempDir('execution-');
  fs.mkdirSync(path.join(dir, 'tests', 'setup'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tests', 'setup', 'global-setup.js'), '');
  fs.writeFileSync(path.join(dir, 'playwright.config.js'), "module.exports = { testDir: './tests', globalSetup: './tests/setup/global-setup.js' };\n");
  return dir;
}

const EMPTY_JUNIT = { status: 'ok', summary: { tests: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 } };

test('extractGlobalErrors: finds errors printed at column 0, not indented test failures', () => {
  const output = [
    'Running 2 tests using 1 worker',
    '  1) tests\\a.spec.js:8:1 › shows the status ─────',
    '',
    '    Error: expect(received).toBe(expected)',
    '',
    `${ESC}[1A${ESC}[2KError: Clean-up failed: could not delete the test case`,
    '',
    '   at ..\\setup\\global-teardown.js:3',
    '  1 failed',
    '  1 error was not a part of any test, see above for details',
  ].join('\r\n');
  const errors = extractGlobalErrors(output);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /^Error: Clean-up failed/);
  assert.doesNotMatch(errors[0], /1 failed/);
});

test('diagnoseExecution: the reported global setup failure, with file, line, URL and login steps', () => {
  const dir = project();
  const e = diagnoseExecution({ exitCode: 1, output: SETUP_TIMEOUT, junit: EMPTY_JUNIT, cwd: dir, env: { ENV: 'uat' }, args: ['--grep', 'TeamChat'] });
  assert.equal(e.category, 'SETUP_FAILURE');
  assert.equal(e.stage, 'global-setup');
  assert.equal(e.failed, true);
  assert.deepEqual(e.location, { file: 'tests/setup/global-setup.js', line: 33, column: null });
  assert.equal(e.error, 'TimeoutError: page.waitForURL: Timeout 30000ms exceeded.');
  assert.deepEqual(e.errorDetails, { timeoutMs: 30000, call: 'page.waitForURL', expectedUrl: '/dashboard/' });
  assert.equal(e.setupFailureKind, 'login-did-not-reach-page');
  assert.equal(e.testsExecuted, false);
  assert.equal(e.junit.tests, 0);
  assert.match(e.recommendedSteps.join('\n'), /\.env\.uat[\s\S]*UAT site/);
  assert.doesNotMatch(e.recommendedSteps.join('\n'), /timeout to|increase/i, 'never suggests raising the timeout');
});

test('diagnoseExecution: categories for each kind of execution failure', () => {
  const dir = project();
  const run = (p) => diagnoseExecution({ cwd: dir, env: {}, junit: EMPTY_JUNIT, output: '', ...p });
  assert.equal(run({ exitCode: 0 }).category, 'PASSED');
  assert.equal(run({ exitCode: 1, output: 'Error: No tests found\n' }).category, 'NO_TESTS_RUN');
  assert.equal(run({ exitCode: 3, junit: { status: 'missing', reason: 'results.xml was not created by this run' } }).category, 'EXECUTION_CRASH');
  assert.equal(run({ exitCode: 130, signal: 'SIGINT' }).category, 'INTERRUPTED');
  assert.equal(run({ exitCode: 1, startError: 'spawn ENOENT' }).category, 'EXECUTION_CRASH');
  const failed = run({ exitCode: 1, junit: { status: 'ok', summary: { tests: 2, passed: 1, failed: 1, flaky: 0, skipped: 0 } } });
  assert.equal(failed.category, 'TESTS_FAILED');
  assert.equal(failed.testsExecuted, true);
  const config = run({
    exitCode: 1,
    junit: { status: 'missing', reason: 'x' },
    output: `Error: Cannot find module './x'\nRequire stack:\n- ${path.join(dir, 'playwright.config.js')}\n    at Module._load (node:internal/modules/cjs/loader:1227:37)\n    at Object.<anonymous> (${path.join(dir, 'playwright.config.js')}:1:1)\n`,
  });
  assert.equal(config.category, 'CONFIGURATION_ERROR');
  assert.equal(config.location.file, 'playwright.config.js');
  assert.ok(!config.errorText.includes(dir), 'absolute project paths are removed');
  const loading = run({ exitCode: 1, output: `SyntaxError: ${path.join(dir, 'tests', 'a.spec.js')}: Unexpected token (1:10)\n\n   at a.spec.js:1\n` });
  assert.equal(loading.category, 'TEST_LOADING_ERROR');
  assert.equal(loading.location.file, 'tests/a.spec.js');
});

test('diagnoseExecution: crash output tail is kept, redacted', () => {
  const dir = project();
  const e = diagnoseExecution({ exitCode: 1, cwd: dir, env: { TEST_PASSWORD: 'sekret-value-1' }, junit: { status: 'missing', reason: 'x' }, output: 'worker died\nlast password sekret-value-1\n' });
  assert.equal(e.category, 'EXECUTION_CRASH');
  assert.match(e.outputTail, /worker died/);
  assert.ok(!e.outputTail.includes('sekret-value-1'));
});

test('readConfigHooks and scrubPaths', () => {
  const dir = project();
  assert.deepEqual(readConfigHooks(dir), { configFile: 'playwright.config.js', testDir: 'tests', globalSetup: 'tests/setup/global-setup.js', globalTeardown: null });
  assert.deepEqual(readConfigHooks(tempDir()), { configFile: null, testDir: 'tests', globalSetup: null, globalTeardown: null });
  assert.equal(scrubPaths('at C:\\Users\\someone\\x.js:1', 'D:\\nowhere'), 'at ~\\x.js:1');
});

test('diagnoseExecution: details and arguments are redacted too', () => {
  const dir = project();
  const secret = 'arg-secret-value-9';
  const block = [
    `TimeoutError: page.waitForURL: Timeout 5000ms exceeded.`,
    '',
    `> 33 |   await page.waitForURL('https://site.test/?token=${secret}');`,
    '    at globalSetup (x)',
  ].join('\n');
  const e = diagnoseExecution({ exitCode: 1, output: block, junit: EMPTY_JUNIT, cwd: dir, env: { TEST_PASSWORD: secret }, args: ['--grep', secret] });
  const json = JSON.stringify(e);
  assert.ok(!json.includes(secret), 'no field of the diagnosis contains the secret');
  assert.deepEqual(e.playwrightArgs, ['--grep', '[REDACTED:KNOWN_SECRET]']);
});
