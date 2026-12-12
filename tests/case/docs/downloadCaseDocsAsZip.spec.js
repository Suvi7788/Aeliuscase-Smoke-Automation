const { test } = require("@playwright/test");
const { uniqueCaseDocTag, caseDocFile, openCaseDocs, caseDocTracker } = require("../../utils/caseDocSetup");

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

test.describe('Merge Document', () => {
    test('Merge Case Document', async ({ page }, testInfo) => {
        const tag = uniqueCaseDocTag('zip');
        const a = caseDocFile(testInfo, `${tag}-a`);
        const b = caseDocFile(testInfo, `${tag}-b`);
        const { docs } = await openCaseDocs(page);
        [a.name, b.name].forEach(own.track);
        const [idA, idB] = await docs.uploadOwnDocuments([a.file, b.file], tag);
        await docs.downloadOwnAsZip([idA, idB], [a.name, b.name]);
        await page.keyboard.press('Escape');
        await docs.deleteOwn(idA, a.name);
        await docs.deleteOwn(idB, b.name);
        [a.name, b.name].forEach(own.untrack);
    });
});
