const { expect } = require("@playwright/test");
// Deleting documents is scoped to automation-owned documents: see DocumentList.delete (inbox lists)
// and CaseDocsSection.deleteOwn (case Docs tab). The former first-row deleteDocument() was removed.
export class DeleteDocumentComponent {
    constructor(page) {
        this.page = page;
    }

    async verifyBatchScanDeleteSuccess() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Batch scan deleted successfully' })).toBeVisible();
    }

    async verifyDocumentDeleteSuccess() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'deleted successfully' })).toBeVisible();
    }
}
