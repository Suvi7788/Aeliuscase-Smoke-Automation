// Synthetic fixture page object for the analyzer's evidence tests. Never run: only read as source.
const { expect } = require('@playwright/test');

class LedgerSection {
  constructor(page) {
    this.page = page;
    this.root = page.locator('app-ledger');
  }

  sidebar(title) {
    return this.page.locator('.p-sidebar').filter({ hasText: title });
  }

  // Saves the form and waits for the API call that stores it
  async save(form, method, api) {
    const saved = this.page.waitForResponse((r) => r.request().method() === method && api.test(new URL(r.url()).pathname), { timeout: 30000 });
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    const response = await saved;
    expect(response.ok(), `${method} ${api}: HTTP ${response.status()}`).toBeTruthy();
    return response.json();
  }

  async editReceipt(receipt, amount) {
    await this.root.locator(`tr[data-id="${receipt.id}"] button[ptooltip="Edit"]`).click();
    const form = this.sidebar('Edit Received Payment');
    await form.locator('input[formcontrolname="amount"]').fill(String(amount));
    return this.save(form, 'PUT', /\/api\/Ledger\/UpdateReceipt$/);
  }

  async editCost(cost, description) {
    await this.root.locator(`tr[data-id="${cost.id}"] button[ptooltip="Edit"]`).click();
    const form = this.sidebar('Edit Cost');
    await form.locator('textarea[formcontrolname="description"]').fill(description);
    return this.save(form, 'PUT', /\/api\/Ledger\/UpdateCost$/);
  }

  totalCell() {
    return this.root.getByRole('row').filter({ hasText: /^\s*TOTAL/ }).locator('td').nth(1);
  }
}

module.exports = { LedgerSection };
