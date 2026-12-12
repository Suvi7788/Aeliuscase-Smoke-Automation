const { test } = require("@playwright/test");
const { uniqueActivitySummary, openCaseActivity, activityTracker } = require("../../utils/activitySetup");

const own = activityTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Add Activity Manually', () => {
    test('Add Activity Manually @smoke', async ({ page }) => {
        const summary = uniqueActivitySummary('Add');
        const { activitySection, caseTabs } = await openCaseActivity(page);
        own.track(summary);
        await activitySection.addOwnActivity(summary);
        await activitySection.expectPersistedCount(summary, caseTabs, 1);
        await activitySection.deleteOwnActivity(summary);
        own.untrack(summary);
    })
})
