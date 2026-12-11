const { Menu } = require('../../pages/Menu');
const { CaseOverviewPage } = require('../../pages/CaseOverviewPage');
const { ActivitySection } = require('../../pages/case/ActivitySection');
const caseData = require('../../data/caseData.json');
const activityData = require('../../data/activityData.json');

// Unique, clearly identifiable summary for a test-owned manual activity.
// Edit/Delete tests act only on the row carrying this summary (ActivitySection.row).
const uniqueActivitySummary = (label) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261209064327123
    return `${activityData.summaryPrefix} - ${label} - ${stamp}`;
};

/** Opens the smoke case (or the given case) on its Activity tab and returns the page objects the activity specs use. */
const openCaseActivity = async (page, caseNo = caseData.caseNo) => {
    const menu = new Menu(page);
    const caseOverview = new CaseOverviewPage(page);
    await menu.searchForCase(caseNo);
    const activitySection = new ActivitySection(page);
    await activitySection.openTab(caseOverview.caseTabs);
    return { activitySection, caseTabs: caseOverview.caseTabs };
};

/**
 * Tracks the activities a test creates. cleanup() deletes any still present (a test that failed part-way)
 * and only ever looks for the tracked summaries.
 */
const activityTracker = (caseNo = caseData.caseNo) => {
    const own = new Set();
    return {
        track: (summary) => own.add(summary),
        untrack: (summary) => own.delete(summary),
        async cleanup(page) {
            if (!own.size) return;
            try {
                await page.goto('/dashboard');
                const { activitySection } = await openCaseActivity(page, caseNo);
                for (const summary of own) {
                    if (await activitySection.row(summary).count()) await activitySection.deleteOwnActivity(summary);
                }
            } catch (e) {
                console.warn(`Activity cleanup failed, check case ${caseNo} for: ${[...own].join(' | ')}\n${e.message}`);
            }
            own.clear();
        },
    };
};

module.exports = { uniqueActivitySummary, openCaseActivity, activityTracker };
