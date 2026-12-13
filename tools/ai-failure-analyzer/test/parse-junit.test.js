'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseJunit, parseJunitFile, splitAttempts } = require('../lib/parse-junit');
const { RESULTS } = require('./helpers');

test('counts failed, skipped, passed and flaky tests', () => {
  const { summary } = parseJunitFile(RESULTS);
  assert.deepEqual(
    { tests: summary.tests, failed: summary.failed, skipped: summary.skipped, passed: summary.passed, flaky: summary.flaky },
    { tests: 14, failed: 11, skipped: 1, passed: 1, flaky: 1 },
  );
});

test('reads file, line, tags and error from a failure', () => {
  const { failures } = parseJunitFile(RESULTS);
  const f = failures.find((x) => x.title === 'Party › Add party @smoke');
  assert.equal(f.file, 'case/party.spec.js', 'Windows classname separators become forward slashes');
  assert.equal(f.line, 21);
  assert.equal(f.column, 5);
  assert.deepEqual(f.tags, ['@smoke']);
  assert.match(f.error, /strict mode violation/);
  assert.match(f.callLog, /waiting for getByRole\('button', \{ name: 'Save' \}\)/);
  assert.doesNotMatch(f.error, /Call log/, 'call log is kept separate from the error');
  assert.equal(f.attachments.length, 2);
});

test('splits retries into attempts and keeps the last attempt as the error', () => {
  const { failures } = parseJunitFile(RESULTS);
  const f = failures.find((x) => x.title === 'Notes › Delete note @smoke');
  assert.equal(f.retries, 2);
  assert.deepEqual(f.attempts.map((a) => a.attempt), [0, 1, 2]);
  assert.match(f.attempts[1].message, /toBeVisible/);
  assert.match(f.error, /locator\.click: Timeout 10000ms exceeded/);
});

test('reads the stack of a script error', () => {
  const { failures } = parseJunitFile(RESULTS);
  const f = failures.find((x) => x.title === 'Party › Edit party @smoke');
  assert.match(f.error, /^TypeError: Cannot read properties of undefined/);
  assert.ok(f.stack.some((l) => l.includes('pages\\PartyPage.js:12:30')));
});

test('strips attachment markers from stdout but keeps the log lines', () => {
  const { failures } = parseJunitFile(RESULTS);
  const f = failures.find((x) => /Case number shown/.test(x.title));
  assert.equal(f.stdout, '[uat] Case AUTOMATION-NEW created');
  assert.equal(f.attachments.length, 2);
  assert.ok(f.attachments[0].startsWith('/home/vsts/'), 'Linux absolute paths are kept as written');
});

test('splitAttempts handles text with no retries', () => {
  const attempts = splitAttempts('Error: boom\n  at x');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].attempt, 0);
});

test('accepts a single <testsuite> root and rejects non-JUnit XML', () => {
  const single = '<testsuite name="s"><testcase name="t" classname="a.spec.js" time="1"><failure message="a.spec.js:3:1 t">Error: boom</failure></testcase></testsuite>';
  assert.equal(parseJunit(single).failures.length, 1);
  assert.throws(() => parseJunit('<html></html>'), /Not a JUnit report/);
});
