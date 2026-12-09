const { test } = require("@playwright/test");
const { uniqueActivitySummary, openCaseActivity, activityTracker } = require("../../utils/activitySetup");

const own = activityTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Delete an Activity', () => {
    test('Delete an Activity @smoke', async ({ page }) => {
        const summary = uniqueActivitySummary('Delete');
        const { activitySection, caseTabs } = await openCaseActivity(page);
        own.track(summary);
        await activitySection.addOwnActivity(summary);
        await activitySection.deleteOwnActivity(summary);
        await activitySection.expectPersistedCount(summary, caseTabs, 0);
        own.untrack(summary);
    })
})
