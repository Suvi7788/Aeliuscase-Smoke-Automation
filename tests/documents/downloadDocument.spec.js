const { test } = require("@playwright/test");
const { DocumentList } = require("../../pages/documents/DocumentList");
const { Menu } = require("../../pages/Menu");
const { ListUnassignedPage } = require("../../pages/documents/ListUnassignedPage");
const { DocumentDownloadComponent } = require("../../pages/documents/components/documentDownload.component");

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.describe('Download Document', () => {
    // Downloads an automation-owned document (read-only)
    test('Download Unassigned Document @smoke', async ({ page }) => {
        const list = new DocumentList(page, 'unassigned');
        const docId = await list.ownDocument();
        await new DocumentDownloadComponent(page).downloadDocument(() => list.rowMenu(docId, 'Download to PC'));
    });
    test('Download Batchscan Document @smoke', async ({ page }) => {
        const list = new DocumentList(page, 'extract');
        const docId = await list.ownDocument();
        await new DocumentDownloadComponent(page).downloadDocument(() => list.rowMenu(docId, 'Download to PC'));
    })
    test('Download Letter Template @smoke', async ({ page }) => {
        const menu = new Menu(page);
        await menu.navigate("document", "letterTemplates");
        const documentDownloadComponent = new DocumentDownloadComponent(page);
        await documentDownloadComponent.downloadLetterTemplate();
    })
});