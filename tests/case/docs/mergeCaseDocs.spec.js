const { test, expect } = require("@playwright/test");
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
    test('Merge Case Document @smoke', async ({ page }, testInfo) => {
        const tag = uniqueCaseDocTag('merge');
        const a = caseDocFile(testInfo, `${tag}-a`);
        const b = caseDocFile(testInfo, `${tag}-b`);
        const mergedName = `${tag}-merged`;
        const { docs, caseTabs } = await openCaseDocs(page);
        [a.name, b.name, mergedName].forEach(own.track);
        const [idA, idB] = await docs.uploadOwnDocuments([a.file, b.file], tag);
        const mergedId = await docs.mergeOwn([idA, idB], [a.name, b.name], mergedName);
        // The merge keeps the originals and adds one new document
        await docs.reopen(caseTabs);
        expect(await docs.ownDocId(mergedName)).toBe(mergedId);
        expect(await docs.ownDocId(a.name)).toBe(idA);
        expect(await docs.ownDocId(b.name)).toBe(idB);
        await docs.deleteOwn(mergedId, mergedName);
        await docs.deleteOwn(idA, a.name);
        await docs.deleteOwn(idB, b.name);
        [a.name, b.name, mergedName].forEach(own.untrack);
    });
});
