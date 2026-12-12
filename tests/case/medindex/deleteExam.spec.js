const { test, expect } = require("@playwright/test");
const partyData = require("../../../data/partyData.json");
const medIndexData = require("../../../data/medIndexData.json");
const { uniqueRequestor, setupOwnProvider, medIndexTracker } = require("../../utils/medIndexSetup");

const own = medIndexTracker();

test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
});

// Removes the test's exam (if still present) and its Medical Provider party
test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('delete Medindex', () => {
    test('delete Medindex @smoke', async ({ page }) => {
        const { medIndex, caseTabs, provider } = await setupOwnProvider(page, 'Delete', own);
        const requestor = uniqueRequestor('Delete');
        own.trackExam(requestor);
        await medIndex.createOwnExam(provider.company, requestor);
        await medIndex.deleteOwnExam(requestor);
        await medIndex.reopen(caseTabs);
        await expect(medIndex.row(requestor)).toHaveCount(0);
        own.untrackExam(requestor);
    })
})
