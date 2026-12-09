const { test } = require("@playwright/test");
const { uniqueActivitySummary, openCaseActivity, activityTracker } = require("../../utils/activitySetup");

const own = activityTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('view delete activity', () => {
    test(' view delete activitys @smoke', async ({ page }) => {
        const summary = uniqueActivitySummary('View Deleted');
        const { activitySection } = await openCaseActivity(page);
        own.track(summary);
        await activitySection.addOwnActivity(summary);
        await activitySection.deleteOwnActivity(summary);
        own.untrack(summary);
        await activitySection.viewDeletedActivities();
        await activitySection.expectDeletedActivityListed(summary);
    })
})
