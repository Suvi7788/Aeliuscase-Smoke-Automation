const { expect } = require('@playwright/test');
const { resolveCaseNo } = require('../../../config/testCase');

class DocumentActionsPage {
    constructor(page) {
        this.page = page;

        // Bulk action dropdown (appears after selection)
        this.bulkActionDropdown = page.getByRole('combobox', { name: 'Select an Action' });

        // Toast message
        this.toastMessage = page.locator('.p-toast-detail');
        this.deleteConfirmBtn = page.getByRole('button', { name: 'Proceed' });

        this.caseField = page.locator('.p-element.p-inputwrapper.full-width > .p-autocomplete > .p-element.p-autocomplete-input');
        this.saveBtn = page.locator('button[ptooltip="Apply"]').first();
        this.taskDocumentTable = page.locator('tr.ng-star-inserted').locator('td').nth(0);
    }


    async verifyBulkActionsVisible() {
        await expect(this.bulkActionDropdown).toBeVisible();
    }

    async selectBulkAction(actionName) {
        await this.bulkActionDropdown.click();
        await this.page.getByRole('option', { name: actionName }).click();
    }

    async confirmDeleteDocument() {
        await this.deleteConfirmBtn.click();
    }

    async verifyToastContains(text) {
        await expect(this.toastMessage).toContainText(text);
    }

    // Main automation case only (not its sub-cases), resolved for the current environment
    async assignDocumentToCase(caseNo) {
        const resolved = resolveCaseNo(caseNo);
        await this.caseField.fill(resolved);
        await this.page.getByRole('option', { name: new RegExp(`^${resolved}\\s`) }).click();
    }

    async saveDocument() {
        await this.saveBtn.click();
    }

    async verifyDocumentAttachedToTask() {
        await expect(this.taskDocumentTable).toBeVisible();
    }
}

module.exports = { DocumentActionsPage };
