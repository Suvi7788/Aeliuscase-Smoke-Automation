const { test } = require("@playwright/test");
const { DocumentList } = require("../../pages/documents/DocumentList");
const { LetterTemplatesPage } = require("../../pages/documents/LetterTemplatesPage");

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.describe('Delete Document', () => {
    // Deletes only an automation-owned document (previously the first document of the shared inbox)
    test('Delete Unassigned Document @smoke', async ({ page }) => {
        const list = new DocumentList(page, 'unassigned');
        const docId = await list.ownDocument();
        await list.delete(docId, 'deleted successfully');
    });
    test('Delete Batchscan Document @smoke', async ({ page }) => {
        const list = new DocumentList(page, 'extract');
        const docId = await list.ownDocument();
        await list.delete(docId, 'deleted successfully');
    })
    // Deletes only a template this test uploaded (previously the first deletable template of the firm library)
    test('Delete Letter Template @smoke', async ({ page }) => {
        const templates = new LetterTemplatesPage(page);
        try {
            const name = await templates.uploadOwnTemplate();
            await templates.deleteOwnTemplate(name);
        } finally {
            await templates.cleanupOwnTemplate();   // no-op once the own template was deleted
        }
    })
});