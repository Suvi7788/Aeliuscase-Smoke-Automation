const { test } = require("@playwright/test");
const DeductionSection = require("../../../../pages/case/DeductionSection");
const settlementData = require("../../../../data/settlementData.json");
const { uniqueSettlementText, deductionCleanup, settlementTracker } = require("../../../utils/settlementSetup");

// Each test adds its own deduction (unique description) to the automation case's injury and removes it afterwards;
// it never touches deductions it did not create.
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

async function createOwn(page, label) {
    const deductions = new DeductionSection(page);
    await deductions.settlement.open();
    await deductions.open();
    const description = uniqueSettlementText('Deduction', label);
    const ref = {};
    const handle = own.onCleanup(deductionCleanup(description, ref));
    ref.id = (await deductions.createOwnDeduction(description, settlementData.deductionAmount)).id;
    return { deductions, description, ref, handle };
}

test.describe('Delete Deduction', () => {
    test('Delete Deduction', async ({ page }) => {
        const { deductions, description, ref, handle } = await createOwn(page, 'Delete');
        await deductions.deleteOwnDeduction(description, ref.id);
        // Persistence: still gone after a reload
        await deductions.reopen();
        await deductions.expectNoDeduction(description);
        own.done(handle);
    });
});
