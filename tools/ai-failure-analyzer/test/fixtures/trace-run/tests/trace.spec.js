// Synthetic tests for trace-run.test.js. All data is fake; the values marked FAKE must never reach a report.
const http = require('http');
const { test, expect } = require('@playwright/test');

const FAKE_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJmYWtlLXRyYWNlLXJ1biJ9.ZmFrZS10cmFjZS1ydW4tc2lnbmF0dXJl';

const PAGE = `<!doctype html><html><body>
<h1>Receipts</h1><div role="alert">Amount is required</div>
<script>
  console.error('Save failed for fake.runner@example.com token ${FAKE_JWT}');
  fetch('/api/Ledger/GetReceipts?caseId=77&access_token=FAKE-ACCESS-TOKEN-RUN', { headers: { Authorization: 'Bearer ${FAKE_JWT}' } });
  fetch('/api/Ledger/UpdateReceivedPayment/41', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: 1, password: 'FAKE-PASSWORD-RUN' }) });
  setTimeout(() => { throw new Error('Cannot read amount for SSN 321-54-9876'); }, 20);
</script></body></html>`;

let server;
let base;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html', 'set-cookie': 'session=FAKE-SESSION-COOKIE-RUN; HttpOnly' });
      return res.end(PAGE);
    }
    if (req.url.startsWith('/api/Ledger/GetReceipts')) return json(200, { data: [{ id: 41, client: 'Fake Clientname' }] });
    if (req.url.startsWith('/api/Ledger/UpdateReceivedPayment')) return json(500, { succeeded: false, message: 'Receipt could not be saved for fake.runner@example.com, phone 555-987-6543' });
    res.writeHead(404);
    return res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function openReceipts(page) {
  await page.goto(`${base}/`);
  await page.waitForLoadState('networkidle');
}

test('receipt save shows a confirmation @trace-fail', async ({ page }) => {
  await openReceipts(page);
  await expect(page.getByText('Receipt saved'), 'confirmation message').toBeVisible({ timeout: 1500 });
});

test('receipts page opens @trace-pass', async ({ page }) => {
  await openReceipts(page);
  await expect(page.getByRole('heading', { name: 'Receipts' })).toBeVisible();
});

test('receipt list refreshes @trace-flaky', async ({ page }, testInfo) => {
  await openReceipts(page);
  // Fails on the first attempt only, so it passes on retry.
  await expect(page.getByText(testInfo.retry === 0 ? 'Not on the page' : 'Receipts').first()).toBeVisible({ timeout: 1500 });
});
