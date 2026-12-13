// Synthetic fixture spec for the analyzer's evidence tests: the same steps for two case types.
const { test, expect } = require('@playwright/test');
const { LedgerSection } = require('../../pages/LedgerSection');

for (const type of ['PI', 'Civil']) {
  test.describe(`[${type}] Ledger`, () => {
    test(`[${type}] Ledger receipt: edit the amount @smoke`, async ({ page }) => {
      const ledger = new LedgerSection(page);
      const receipt = { id: 41 };
      await ledger.editReceipt(receipt, '125.50');
      await expect(ledger.totalCell()).toHaveText('$125.50');
    });

    test(`[${type}] Ledger cost: edit the description @smoke`, async ({ page }) => {
      const ledger = new LedgerSection(page);
      await ledger.editCost({ id: 42 }, 'Edited cost');
      await expect(page.getByText('Cost updated')).toBeVisible();
    });

    test(`[${type}] Ledger total shows the receipts @smoke`, async ({ page }) => {
      const ledger = new LedgerSection(page);
      await expect(ledger.totalCell()).toHaveText('$100.00');
    });
  });
}
