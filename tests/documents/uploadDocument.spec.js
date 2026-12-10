const { test } = require("@playwright/test");
const { Menu } = require("../../pages/Menu");
const { ListUnassignedPage } = require("../../pages/documents/ListUnassignedPage");
const { DocumentUploadComponent } = require("../../pages/documents/components/documentUpload.component");
const { LetterTemplatesPage } = require("../../pages/documents/LetterTemplatesPage");
const routes = require("../../config/routes");
const caseData = require("../../data/caseData.json");
const { CaseTabs } = require("../../pages/case/CaseTabs");
const { CaseDocsSection } = require("../../pages/case/CaseDocsSection");

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.describe('Upload Document', () => {
    test('Upload Document Unassigned @smoke', async ({ page }) => {
        const listUnassignedPage = new ListUnassignedPage(page);
        const menu = new Menu(page);
        const documentUpload = new DocumentUploadComponent(page);
        await menu.navigate("document", "uploadUnassigned");
        await documentUpload.uploadDocument('tests/fixtures/testUnassigned.pdf');
        await documentUpload.startUpload();
        await documentUpload.verifyUploadNavigation(routes.listUnassigned);
    })

    test('Upload Document Batchscan @smoke', async ({ page }) => {
        const documentUpload = new DocumentUploadComponent(page);
        const menu = new Menu(page);
        await menu.navigate("document", "uploadBatchscan");
        await documentUpload.uploadDocument('tests/fixtures/testBatchscan.pdf');
        await documentUpload.verifyUploadSuccessMessage();
        await documentUpload.scanDocument();
        await documentUpload.verifyScanCompleted();
        await documentUpload.verifyUploadNavigation(routes.listBatchscan);
    })

    // Uploads the fixture template, checks it is listed in the library, then removes this test's own upload
    test('Upload Letter Template @smoke', async ({ page }) => {
        const templates = new LetterTemplatesPage(page);
        try {
            const name = await templates.uploadOwnTemplate();
            await templates.deleteOwnTemplate(name);
        } finally {
            await templates.cleanupOwnTemplate();   // no-op once the own template was deleted
        }
    })

})