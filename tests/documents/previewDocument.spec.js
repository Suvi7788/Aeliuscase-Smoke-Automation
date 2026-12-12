const { test } = require("@playwright/test");
const { DocumentList } = require("../../pages/documents/DocumentList");
const { DocumentPreviewComponent } = require("../../pages/documents/components/documentPreview.component");

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

// Previews an automation-owned document (read-only) via its row's Options -> Preview Document
// (rows no longer render a '.thumbnail-img' image, only a file-type icon)
test.describe('Preview Documents', () => {
    for (const [name, kind] of [['Preview Unassigned Document @smoke', 'unassigned'], ['Preview Batchscan Document @smoke', 'extract']]) {
        test(name, async ({ page }) => {
            const list = new DocumentList(page, kind);
            const docId = await list.ownDocument();
            await list.rowMenu(docId, 'Preview Document');
            await new DocumentPreviewComponent(page).expectLoaded(false);
        });
    }
});
