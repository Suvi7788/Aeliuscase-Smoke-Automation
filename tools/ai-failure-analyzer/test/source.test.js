'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseFrames, toRepoPath, enclosingFunction, requestOnLine, collectSourceEvidence, describeCallPath } = require('../lib/source');
const { parseJunitFile } = require('../lib/parse-junit');
const { EVIDENCE, EVIDENCE_RESULTS, failure, tempDir } = require('./helpers');

const opts = { sourceRoot: EVIDENCE, testDir: 'tests' };
const byTitle = (re) => parseJunitFile(EVIDENCE_RESULTS).failures.find((f) => re.test(f.title));

test('stack frames: Windows, Linux, relative and file:// paths become repository paths; others are dropped', () => {
  const root = path.resolve('D:/work/repo');
  assert.equal(toRepoPath('D:\\work\\repo\\pages\\case\\BooksSection.js', root, 'tests'), 'pages/case/BooksSection.js');
  assert.equal(toRepoPath('/home/vsts/work/1/s/tests/caseTypes/books.spec.js', root, 'tests'), 'tests/caseTypes/books.spec.js', 'another machine: re-rooted');
  assert.equal(toRepoPath('..\\pages\\case\\BooksSection.js', root, 'tests'), 'pages/case/BooksSection.js', "Playwright's location is relative to testDir");
  assert.equal(toRepoPath('file:///D:/work/repo/utils/dates.js', root, 'tests'), 'utils/dates.js');
  assert.equal(toRepoPath('D:\\work\\repo\\node_modules\\playwright-core\\lib\\x.js', root, 'tests'), null);
  assert.equal(toRepoPath('node:internal/process/task_queues', root, 'tests'), null);
  assert.equal(toRepoPath('C:\\elsewhere\\script.js', root, 'tests'), null, 'outside the project and no project folder');
});

test('the same location printed twice is one frame, keeping the function name; Playwright internals are skipped', () => {
  const frames = parseFrames([
    'at ..\\pages\\LedgerSection.js:16',
    'at LedgerSection.save (D:\\agent\\_work\\7\\s\\pages\\LedgerSection.js:16:29)',
    'at Object.<anonymous> (D:\\agent\\node_modules\\playwright-core\\lib\\client\\page.js:400:3)',
    'at async LedgerSection.editReceipt (D:\\agent\\_work\\7\\s\\pages\\LedgerSection.js:27:17)',
    'at D:\\agent\\_work\\7\\s\\tests\\caseTypes\\ledger.spec.js:10:7',
    'at async Promise.all (index 0)',
  ], opts);
  assert.deepEqual(frames.map((f) => [f.file, f.line, f.function, f.role]), [
    ['pages/LedgerSection.js', 16, 'LedgerSection.save', 'page-object'],
    ['pages/LedgerSection.js', 27, 'LedgerSection.editReceipt', 'page-object'],
    ['tests/caseTypes/ledger.spec.js', 10, null, 'test'],
  ]);
});

test('finds the enclosing test, method or function', () => {
  const lines = [
    'class X {',
    '  async save(form, method, api) {',
    '    if (a) {',
    '      await go();',
    '    }',
    '  }',
    '}',
    "test(T('Books receipt: add @smoke'), async ({ page }) => {",
    '  await step();',
    '});',
    'const helper = async (x) => {',
    '  return x;',
    '};',
  ];
  assert.deepEqual(enclosingFunction(lines, 4), { kind: 'method', name: 'save', line: 2 }, 'skips the if block');
  assert.deepEqual(enclosingFunction(lines, 9), { kind: 'test', name: 'Books receipt: add @smoke', line: 8 });
  assert.deepEqual(enclosingFunction(lines, 12), { kind: 'function', name: 'helper', line: 11 });
});

test('reads the HTTP method and URL pattern written on a line of code', () => {
  assert.deepEqual(requestOnLine("const { sent } = await this.save(form, 'PUT', /\\/api\\/CaseBooks\\/\\w*Receive\\w*$/i);"), { method: 'PUT', pattern: '/\\/api\\/CaseBooks\\/\\w*Receive\\w*$/i', patternKind: 'regex' });
  assert.deepEqual(requestOnLine('this.confirmDelete(row, "Delete", "x", new RegExp(`/api/CaseBooks/DeleteReceivedPayment/${own.id}$`));'), { method: null, pattern: '/api/CaseBooks/DeleteReceivedPayment/${own.id}$', patternKind: 'template' });
  assert.deepEqual(requestOnLine("await page.waitForResponse('/api/Users/Me')"), { method: null, pattern: '/api/Users/Me', patternKind: 'string' });
  assert.equal(requestOnLine('const total = a / b / c;'), null, 'division is not a URL pattern');
});

test('source evidence follows the call path: failing step, page-object methods and the expected request', () => {
  const src = collectSourceEvidence(byTitle(/\[PI\] Ledger receipt/), opts);
  assert.equal(describeCallPath(src.callPath), 'LedgerSection.save (pages/LedgerSection.js:16) <- LedgerSection.editReceipt (pages/LedgerSection.js:27) <- [${type}] Ledger receipt: edit the amount @smoke (tests/caseTypes/ledger.spec.js:10)');
  assert.deepEqual(src.testDeclaration, { file: 'tests/caseTypes/ledger.spec.js', line: 7 });
  assert.deepEqual(src.failingTestLine, { file: 'tests/caseTypes/ledger.spec.js', line: 10 }, 'the failing step, not the test declaration');
  assert.deepEqual(src.expectedRequests, [{ method: 'PUT', pattern: '/\\/api\\/Ledger\\/UpdateReceipt$/', patternKind: 'regex', declaredAt: 'pages/LedgerSection.js:27' }]);

  const [save, caller, spec] = src.snippets;
  assert.equal(save.enclosing.name, 'save');
  assert.match(save.code, />\s+16 \| .*waitForResponse/);
  assert.ok(save.networkWaits.length === 1 && save.selectors.some((s) => /getByRole\('button'/.test(s)));
  assert.match(caller.code, />\s+27 \| .*UpdateReceipt/);
  assert.doesNotMatch(caller.code, /editCost|UpdateCost/, 'the snippet stays inside its own method');
  assert.ok(!caller.selectors.some((s) => /cost\.id/.test(s)), 'no selectors from the neighbouring method');
  assert.match(spec.code, />\s+10 \| .*editReceipt/);
  assert.match(spec.code, /^\s+7 \| /m, 'the test declaration is shown');
  assert.equal(src.unavailable.length, 0);
});

test('a project method called on the failing test line is shown even though it is not on the stack', () => {
  const src = collectSourceEvidence(byTitle(/Ledger total/), opts);
  assert.equal(src.callPath.length, 1);
  assert.deepEqual(src.relatedHelpers, [{ file: 'pages/LedgerSection.js', line: 37, function: 'totalCell' }]);
  const helper = src.snippets.find((s) => s.role === 'related-helper');
  assert.match(helper.code, /getByRole\('row'\)/);
  assert.deepEqual(src.expectedRequests, [], 'an assertion is not a network wait');
});

test('without a project stack frame, the JUnit location of the test is used', () => {
  const f = failure({ file: 'caseTypes/ledger.spec.js', line: 20, stack: [], error: 'Error: something' });
  const src = collectSourceEvidence(f, opts);
  assert.equal(src.snippets[0].fromJunitLocation, true);
  assert.match(src.snippets[0].code, />\s+20 \| /);
});

test('missing or changed source files are reported, not guessed', () => {
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, 'pages'));
  fs.writeFileSync(path.join(dir, 'pages', 'Short.js'), 'class Short {}\n');
  const f = failure({
    file: 'gone.spec.js',
    stack: ['at Short.go (/ci/s/pages/Short.js:90:1)', 'at /ci/s/tests/gone.spec.js:5:3'],
  });
  const src = collectSourceEvidence(f, { sourceRoot: dir, testDir: 'tests' });
  assert.equal(src.snippets.length, 0);
  assert.ok(src.unavailable.some((u) => /pages\/Short\.js:90 is past the end/.test(u)));
  assert.ok(src.unavailable.some((u) => /tests\/gone\.spec\.js could not be read/.test(u)));
  assert.equal(src.callPath.length, 2, 'the call path is still known from the stack');
});
