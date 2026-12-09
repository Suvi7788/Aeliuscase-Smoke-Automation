const { test } = require("@playwright/test");
const SettlementSection = require("../../../pages/case/SettlementSection");
const settlementData = require("../../../data/settlementData.json");
const { setupOwnDefenseParty, settlementTracker } = require("../../utils/settlementSetup");

// Each test adds its own Defense Attorney party (needed as Defense Negotiator) and its own settlement on the
// automation case, identifies the settlement by the id it got when saved, and removes both afterwards.
// The settlement panel is wider than 1280px (same layout issue as the Docs table).
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Edit Settlement', () => {
    test('Edit Settlement @smoke', async ({ page }) => {
        const party = await setupOwnDefenseParty(page, 'Edit', own);
        const settlementSection = new SettlementSection(page);
        await settlementSection.openFromCase();
        const settlement = await settlementSection.createOwnSettlement(party);
        own.trackSettlement(settlement);
        await settlementSection.expectOwnSettlement(settlement, party, settlementData.amount);
        await settlementSection.editOwnSettlement(settlement, settlementData.updatedAmount);
        // Persistence: the new amount is shown after reopening
        await settlementSection.expectOwnSettlement(settlement, party, settlementData.updatedAmount);
        await settlementSection.deleteOwnSettlement(settlement);
        own.untrackSettlement(settlement);
    })
})
