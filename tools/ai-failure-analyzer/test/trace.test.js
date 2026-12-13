'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { openZip } = require('../lib/zip');
const { readTrace, matchExpected, publicTrace, sanitizeUrl, errorMessageFrom } = require('../lib/trace');
const { pageMessages } = require('../lib/evidence');
const { EVIDENCE_TRACE, tempDir, writeZip } = require('./helpers');

// Values planted in the fixture trace that must never be read out of it.
const NEVER_READ = ['fake-session-cookie-value', 'fake-password-in-body', 'fake-access-token', 'eyJhbGciOiJIUzI1NiJ9', 'Jane Fakeperson', '123-45-6789', 'Bearer'];

test('zip reader: reads deflated entries, refuses non-ZIP, damaged and oversized input', () => {
  const dir = tempDir();
  const ok = writeZip(path.join(dir, 'a.zip'), { 'a.txt': 'hello', 'b/c.json': '{"x":1}' });
  const zip = openZip(ok);
  assert.deepEqual(zip.names, ['a.txt', 'b/c.json']);
  assert.equal(zip.read('a.txt').toString(), 'hello');
  assert.throws(() => zip.read('a.txt', 2), /over the 2-byte limit/);
  assert.throws(() => zip.read('nope'), /no entry/);

  const notZip = path.join(dir, 'x.zip');
  fs.writeFileSync(notZip, 'FAKE-TRACE content that is not a zip archive');
  assert.throws(() => openZip(notZip), /not a ZIP archive/);
  const damaged = path.join(dir, 'd.zip');
  const bytes = fs.readFileSync(ok);
  const centralDirectory = bytes.readUInt32LE(bytes.length - 22 + 16);
  bytes.writeUInt32LE(0, centralDirectory); // break the first central directory signature
  fs.writeFileSync(damaged, bytes);
  assert.throws(() => openZip(damaged), /damaged ZIP central directory/);
  assert.throws(() => openZip(ok, { maxArchiveBytes: 10, maxEntryBytes: 10 }), /over the 10-byte limit/);
});

test('reads a real Playwright trace: requests, statuses, failures and short error messages only', () => {
  const t = readTrace(EVIDENCE_TRACE);
  assert.equal(t.available, true);
  assert.deepEqual(
    { requests: t.counts.requests, api: t.counts.apiRequests, failedApi: t.counts.failedApiRequests, failedResources: t.counts.failedResources, pageErrors: t.counts.pageErrors },
    { requests: 6, api: 4, failedApi: 3, failedResources: 1, pageErrors: 1 },
  );
  const byPath = Object.fromEntries(t.failedRequests.map((n) => [n.path, n]));
  assert.equal(byPath['/api/Ledger/UpdateReceivedPayment/{id}'].status, 500, 'record ids in paths are masked');
  assert.match(byPath['/api/Ledger/UpdateReceivedPayment/{id}'].errorMessage, /^succeeded: false; message: Object reference not set/);
  assert.equal(byPath['/api/Ledger/AddNote'].errorMessage, 'title: One or more validation errors occurred.; Amount: The Amount field is required.');
  assert.equal(byPath['/api/Ledger/Ping'].failure, 'net::ERR_UNSAFE_PORT');
  assert.equal(byPath['/api/Ledger/Ping'].status, null);
  const list = t.recentApiRequests.find((n) => n.path === '/api/Ledger/GetReceipts');
  assert.deepEqual(list.queryParams, ['caseId', 'access_token'], 'parameter names only, never values');
  assert.deepEqual(t.failedResources.map((n) => [n.path, n.status]), [['/assets/missing-logo.png', 404]]);

  assert.equal(t.consoleErrors.length, 1, 'repeated console errors are folded');
  assert.equal(t.consoleErrors[0].count, 2);
  assert.equal(t.counts.consoleResourceErrors, 4, '"Failed to load resource" messages are counted, not repeated');
  assert.deepEqual(t.pageErrors.map((e) => e.message), ["Cannot read properties of undefined (reading 'amount')"]);

  const json = JSON.stringify(publicTrace(t));
  for (const v of NEVER_READ) assert.ok(!json.includes(v), `"${v}" must not be read from the trace`);
  assert.doesNotMatch(json, /"headers"|"cookies"|postData|ssn/i);
});

test('test-runner trace names, third-party noise and malformed lines', () => {
  const dir = tempDir();
  const res = (method, url, status, extra = {}) => JSON.stringify({ type: 'resource-snapshot', snapshot: { request: { method, url, headers: [{ name: 'Cookie', value: 'sid=SHOULD-NOT-APPEAR' }] }, response: { status, statusText: '', headers: [], content: { mimeType: 'application/json', size: 10 } }, _monotonicTime: 100, ...extra } });
  const file = writeZip(path.join(dir, 'trace.zip'), {
    'test.trace': '{"type":"before","title":"step"}\n',
    '0-trace.network': [
      res('POST', 'https://uat.example.test/api/Cases/Save/550e8400-e29b-41d4-a716-446655440000', 503),
      res('POST', 'https://www.google.com/recaptcha/api2/reload?k=SITEKEY', 200),
      res('GET', 'https://uat.example.test/main.js', 200),
      '{not json',
    ].join('\n'),
    '0-trace.trace': [
      JSON.stringify({ type: 'console', messageType: 'warning', text: 'noise', time: 10 }),
      JSON.stringify({ type: 'console', messageType: 'error', text: 'Failed to load resource: the server responded with a status of 503 ()', time: 20 }),
      JSON.stringify({ type: 'console', messageType: 'error', text: 'ERROR Error: Http failure response', location: { url: 'https://uat.example.test/main.js?v=1' }, time: 30 }),
    ].join('\n'),
  });
  const t = readTrace(file);
  assert.equal(t.available, true);
  assert.equal(t.counts.ignoredThirdParty, 1, 'reCAPTCHA and analytics hosts are left out');
  assert.equal(t.counts.unreadableRecords, 1);
  assert.deepEqual(t.failedRequests.map((n) => [n.method, n.host, n.path, n.status]), [['POST', 'uat.example.test', '/api/Cases/Save/{id}', 503]]);
  assert.deepEqual(t.consoleErrors, [{ text: 'ERROR Error: Http failure response', source: 'uat.example.test/main.js', count: 1 }], 'warnings and resource errors are not listed');
  assert.ok(!JSON.stringify(publicTrace(t)).includes('SHOULD-NOT-APPEAR'));

  const empty = writeZip(path.join(dir, 'empty.zip'), { 'test.trace': '' });
  assert.deepEqual(readTrace(empty), { available: false, reason: 'the trace contains no browser recording' });
  assert.match(readTrace(path.join(dir, 'missing.zip')).reason, /could not be read/);
});

test('was the expected request sent? yes, no (with similar requests), or unknown', () => {
  const t = readTrace(EVIDENCE_TRACE);
  const [notSent] = matchExpected([{ method: 'PUT', pattern: '/\\/api\\/Ledger\\/UpdateReceipt$/', patternKind: 'regex', declaredAt: 'pages/LedgerSection.js:27' }], t);
  assert.equal(notSent.seen, false);
  assert.match(notSent.note, /no request matching/);
  assert.ok(notSent.similarRequests.some((n) => n.path === '/api/Ledger/UpdateReceivedPayment/{id}' && n.status === 500), 'requests to the same API area are listed');

  const [sent] = matchExpected([{ method: 'PUT', pattern: '/\\/api\\/Ledger\\/UpdateReceivedPayment\\/\\d+$/', patternKind: 'regex' }], t);
  assert.equal(sent.seen, true);
  assert.equal(sent.matches[0].status, 500);

  const [otherMethod] = matchExpected([{ method: 'POST', pattern: '/\\/api\\/Ledger\\/UpdateReceivedPayment/', patternKind: 'regex' }], t);
  assert.equal(otherMethod.seen, false);
  assert.match(otherMethod.note, /sent with method PUT, not POST/);
  assert.equal(otherMethod.sameUrlOtherMethod.length, 1);

  const [template] = matchExpected([{ method: null, pattern: '/api/Ledger/UpdateReceivedPayment/${own.id}', patternKind: 'template' }], t);
  assert.equal(template.seen, true, 'template placeholders match one path segment');

  assert.equal(matchExpected([{ method: 'GET', pattern: '/api/x', patternKind: 'string' }], null)[0].seen, null);
  assert.match(matchExpected([{ method: 'GET', pattern: '/(/', patternKind: 'regex' }], t)[0].note, /could not be evaluated/);
});

test('URLs are reduced to host, masked path and parameter names', () => {
  assert.deepEqual(sanitizeUrl('https://uat.example.test/api/Cases/123/Notes/9f1c2b3a4d5e6f708192a3b4?caseId=5&access_token=x&caseId=6'), {
    host: 'uat.example.test', path: '/api/Cases/{id}/Notes/{id}', query: ['caseId', 'access_token'], rawPath: '/api/Cases/123/Notes/9f1c2b3a4d5e6f708192a3b4',
  });
  assert.equal(sanitizeUrl('data:text/html,<b>x</b>').path, '(data URL)');
  assert.equal(sanitizeUrl('not a url').path, '(unparseable URL)');
});

test('only the error fields of a JSON error body are kept, shortened', () => {
  const body = (o) => Buffer.from(JSON.stringify(o));
  assert.equal(errorMessageFrom(body({ succeeded: false, errors: ['A', 'B'], data: { secret: 'x' } })), 'succeeded: false; A; B');
  assert.equal(errorMessageFrom(body({ error: 'invalid_grant', error_description: 'recaptcha_failed' })), 'error: invalid_grant; error_description: recaptcha_failed');
  assert.equal(errorMessageFrom(body({ data: { id: 1 } })), null, 'no error field, nothing kept');
  assert.equal(errorMessageFrom(Buffer.from('<html>error</html>')), null);
  assert.ok(errorMessageFrom(body({ message: 'x'.repeat(1000) })).length < 320);
});

test('page messages: alerts and validation text, not navigation labels', () => {
  const md = [
    '- link "JetFile Alerts" [ref=e3] [cursor=pointer]:',
    '- alert [ref=e9]: "Warning: Accident / intake context is missing for this PI case."',
    '- generic [ref=e7]: The Amount field is required.',
    '- alert [ref=e10]',
    '- status [ref=e11]: Saved',
    '- generic [ref=e12]: Amount',
  ].join('\n');
  assert.deepEqual(pageMessages(md), ['Warning: Accident / intake context is missing for this PI case.', 'The Amount field is required.', 'Saved']);
  assert.deepEqual(pageMessages(''), []);
});
