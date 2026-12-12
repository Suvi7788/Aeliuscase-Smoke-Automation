const { test } = require("@playwright/test");
const SettlementSection = require("../../../../pages/case/SettlementSection");
const { setupOwnMedicalBill, settlementTracker } = require("../../../utils/settlementSetup");

// Print needs at least one medical bill ("No Medical Bills available to print." otherwise): the test adds its own
// Medical Provider party with one bill, prints the summary, then removes the bill and the party.
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Add New Negotiation', () => {
    test('Add New Negotiation @smoke', async ({ page }) => {
        const bill = await setupOwnMedicalBill(page, 'Print', own);
        const settlementSection = new SettlementSection(page);
        await settlementSection.openFromCase();
        await settlementSection.openMedicalSummary();
        await settlementSection.expectMedicalSummaryRow(bill.company, bill.billed);
        await settlementSection.printMedicalSummary(bill.company, bill.billed);
    })
})
