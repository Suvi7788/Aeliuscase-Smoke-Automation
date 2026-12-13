// Rebuilds the evidence fixture's trace.zip: a real Playwright trace recorded against a throwaway
// localhost server. All data is fake (names, email, phone, token, cookie) so the tests can check it
// is redacted or never read. Not run by the tests; run it by hand only if the trace must change:
//   node tools/ai-failure-analyzer/test/fixtures/evidence/make-trace.js
'use strict';

const http = require('http');
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, 'test-results', 'caseTypes-ledger-PI-Ledger-PI-Ledger-receipt-edit-the-amount-smoke-chromium-retry1', 'trace.zip');
const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlLXVzZXItMDAxIn0.ZmFrZS1zaWduYXR1cmUtbm90LXJlYWw';

const PAGE = `<!doctype html><html><body>
<h1>Ledger</h1>
<div class="p-sidebar"><input formcontrolname="amount" value="125.50"><button>Save</button></div>
<img src="/assets/missing-logo.png">
<script>
  console.log('ledger loaded');
  console.warn('deprecated option used');
  console.error('Could not refresh receipts for fake.person@example.com (555-123-4567)');
  console.error('Could not refresh receipts for fake.person@example.com (555-123-4567)');
  fetch('/api/Ledger/GetReceipts?caseId=12345&access_token=fake-access-token', { headers: { Authorization: 'Bearer ${FAKE_JWT}' } });
  fetch('/api/Ledger/UpdateReceivedPayment/41', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 41, amount: 125.5, password: 'fake-password-in-body' }) });
  fetch('/api/Ledger/AddNote', { method: 'POST', body: '{}' });
  fetch('http://127.0.0.1:1/api/Ledger/Ping').catch(() => {});
  setTimeout(() => { throw new Error('Cannot read properties of undefined (reading \\'amount\\')'); }, 50);
</script></body></html>`;

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('set-cookie', 'session=fake-session-cookie-value; HttpOnly');
    res.setHeader('content-type', 'text/html');
    return res.end(PAGE);
  }
  if (req.url.startsWith('/api/Ledger/GetReceipts')) return json(res, 200, { succeeded: true, data: [{ id: 41, clientName: 'Jane Fakeperson', phone: '555-123-4567' }] });
  if (req.url.startsWith('/api/Ledger/UpdateReceivedPayment')) {
    return json(res, 500, { succeeded: false, message: 'Object reference not set to an instance of an object.', errors: ['Receipt 41 could not be updated for fake.person@example.com'], data: { ssn: '123-45-6789' } });
  }
  if (req.url.startsWith('/api/Ledger/AddNote')) return json(res, 400, { title: 'One or more validation errors occurred.', errors: { Amount: ['The Amount field is required.'] } });
  res.statusCode = 404;
  return res.end('not found');
});

server.listen(0, '127.0.0.1', async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    // Playwright records network traffic only when snapshots are on (the test runner always turns them on).
    await context.tracing.start({ screenshots: false, snapshots: true });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForTimeout(1000);
    await context.tracing.stop({ path: OUT });
    console.log(`written ${path.relative(process.cwd(), OUT)}`);
  } finally {
    await browser.close();
    server.close();
  }
});
