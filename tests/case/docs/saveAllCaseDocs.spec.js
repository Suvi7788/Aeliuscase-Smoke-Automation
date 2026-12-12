const { test } = require("@playwright/test");
const { uniqueCaseDocFile, openCaseDocs, caseDocTracker } = require("../../utils/caseDocSetup");
const documentData = require("../../../data/documentData.json");

const own = caseDocTracker();

// The Docs table is wider than a 1280px viewport (its action column sits off-screen and the sticky toolbar
// overlaps rows while it scrolls sideways), so these tests use a full-HD viewport.
test.use({ viewport: { width: 1920, height: 1080 } });

test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Download Document', () => {
    test('Download Case Document', async ({ page }, testInfo) => {
        const { file, name } = uniqueCaseDocFile(testInfo, 'saveall');
        const { docs, caseTabs } = await openCaseDocs(page);
        own.track(name);
        const docId = await docs.uploadOwnDocument(file, name);
        await docs.setDocInfo(docId, { type: documentData.saveAllDocType });
        await docs.saveAll();
        await docs.reopen(caseTabs);
        await docs.expectDocInfo(docId, { type: documentData.saveAllDocType });
        await docs.deleteOwn(docId, name);
        own.untrack(name);
    });
});
