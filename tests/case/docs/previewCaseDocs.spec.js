const { test } = require("@playwright/test");
const { uniqueCaseDocFile, openCaseDocs, caseDocTracker } = require("../../utils/caseDocSetup");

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

test.describe('Preview Documents', () => {
    test('Preview Case Document @smoke', async ({ page }, testInfo) => {
        const { file, name } = uniqueCaseDocFile(testInfo, 'preview');
        const { docs } = await openCaseDocs(page);
        own.track(name);
        const docId = await docs.uploadOwnDocument(file, name);
        await docs.previewOwn(docId);
        await page.keyboard.press('Escape');
        await docs.deleteOwn(docId, name);
        own.untrack(name);
    });
});
