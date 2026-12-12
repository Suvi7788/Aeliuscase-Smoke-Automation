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

test.describe('edit Medindex', () => {
    test('edit Medindex @smoke', async ({ page }) => {
        const { medIndex, caseTabs, provider } = await setupOwnProvider(page, 'Edit', own);
        const requestor = uniqueRequestor('Edit');
        own.trackExam(requestor);
        await medIndex.createOwnExam(provider.company, requestor);
        await medIndex.updateOwnExamStatus(requestor, medIndexData.updatedStatus);
        await medIndex.reopen(caseTabs);
        await expect(medIndex.row(requestor)).toContainText(medIndexData.updatedStatus);
        await medIndex.deleteOwnExam(requestor);
        own.untrackExam(requestor);
    })
})
