const { test } = require("@playwright/test");
const CostSection = require("../../../../pages/case/CostSection");
const settlementData = require("../../../../data/settlementData.json");
const { uniqueSettlementText, settlementTracker } = require("../../../utils/settlementSetup");

// Requests one general check (unique description) payable to the automation case's own applicant and
// removes that request afterwards by the id its save returned; existing checks are never touched.
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Add New Cost', () => {
    test('Add New Cost', async ({ page }) => {
        const costs = new CostSection(page);
        await costs.open();
        const description = uniqueSettlementText('Check Request', 'Add');
        const ref = {};
        const handle = own.onCleanup(async () => { if (ref.id) await costs.deleteOwnCheckRequest(ref.id, description); });
        ref.id = (await costs.requestOwnGeneralCheck({ payableTo: settlementData.checkPayableTo, amount: settlementData.checkAmount, description })).id;
        // Persistence: listed in the Cost panel after a reload
        await costs.reopen();
        await costs.expectOwnCheckRequest(ref.id, settlementData.checkAmount);
        await costs.deleteOwnCheckRequest(ref.id, description);
        own.done(handle);
    });
});
