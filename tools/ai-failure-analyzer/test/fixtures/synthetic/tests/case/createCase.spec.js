// Synthetic fixture source, used only by the analyzer's unit tests.
const { test, expect } = require('@playwright/test');

test.describe('Create Case', () => {
  test('Case number shown after save @smoke', async ({ page }) => {
    await page.goto('/cases/new');
    await page.getByRole('button', { name: 'Save' }).click();
    // 38 is the failing line in results.xml; lines are padded so the snippet has context.
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    //
    await expect(page.locator('.case-header .case-number')).toHaveText('AE00200');
  });
});
