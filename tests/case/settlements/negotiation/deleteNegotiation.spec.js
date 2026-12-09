const { test } = require("@playwright/test");
const NegotiationSection = require("../../../../pages/case/NegotiationSection");
const settlementData = require("../../../../data/settlementData.json");
const { uniqueSettlementText, negotiationCleanup, settlementTracker } = require("../../../utils/settlementSetup");

// Each test adds its own negotiation (unique description) to the automation case's injury and removes it
// afterwards; negotiations it did not create are never touched.
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

async function createOwn(page, label, type = settlementData.negotiationType) {
    const negotiations = new NegotiationSection(page);
    await negotiations.settlement.open();
    await negotiations.open();
    const negotiation = { type, amount: settlementData.negotiationAmount, description: uniqueSettlementText('Negotiation', label) };
    const ref = {};
    const handle = own.onCleanup(negotiationCleanup(negotiation.description, ref));
    ref.id = (await negotiations.createOwnNegotiation(negotiation)).id;
    return { negotiations, negotiation, ref, handle };
}

test.describe('Delete Negotiation', () => {
    test('Delete Negotiation @smoke', async ({ page }) => {
        const { negotiations, negotiation, ref, handle } = await createOwn(page, 'Delete');
        await negotiations.deleteOwnNegotiation(negotiation.description, ref.id);
        // Persistence: still gone after a reload
        await negotiations.reopen();
        await negotiations.expectNoNegotiation(negotiation.description);
        own.done(handle);
    });
});
