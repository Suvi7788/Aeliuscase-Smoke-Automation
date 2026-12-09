const { test } = require("@playwright/test");
const activityData = require("../../../data/activityData.json");
const { uniqueActivitySummary, openCaseActivity, activityTracker } = require("../../utils/activitySetup");

const own = activityTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

const editOwnActivity = async (page, label, via) => {
    const summary = uniqueActivitySummary(label);
    const updated = `${summary} - ${activityData.updatedSuffix}`;
    const { activitySection, caseTabs } = await openCaseActivity(page);
    own.track(summary);
    await activitySection.addOwnActivity(summary);
    own.track(updated);
    await activitySection.updateOwnActivity(summary, updated, via);
    // The updated summary contains the original one, so an exact count of 1 also proves no duplicate was saved.
    await activitySection.expectPersistedCount(updated, caseTabs, 1);
    await activitySection.expectPersistedCount(summary, caseTabs, 1);
    await activitySection.deleteOwnActivity(updated);
    own.untrack(summary);
    own.untrack(updated);
};

test.describe('Edit Activity', () => {
    test('Edit Activity list Button Edit @smoke', async ({ page }) => {
        await editOwnActivity(page, 'Edit Row', 'row');
    })

    test('Edit Activity Options Edit @smoke', async ({ page }) => {
        await editOwnActivity(page, 'Edit Options', 'options');
    })
})
