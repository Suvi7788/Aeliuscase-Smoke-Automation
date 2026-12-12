// pages/components/ReferforVocationalServicesForm.js
const { expect } = require('@playwright/test');
const path = require('path');

/**
 * Case dashboard -> "Refer for Vocational Services" side panel.
 *
 * A case has at most one referral (GET /api/VocationalServiceReferral?caseId=<id>). Without one the panel opens in edit
 * mode; with one it opens read-only with an Edit button. Save sends POST (new) or PUT (existing) /api/VocationalServiceReferral and then uploads
 * the attached files (POST /api/CommonDocuments/upload, form 30, header = referral id). Save sends nothing when no file
 * is attached. Files are viewed via GET /api/CommonDocuments/<id>/stream and deleted via DELETE /api/CommonDocuments/<id>.
 */
class ReferforVocationalServicesForm {
    constructor(page) {
        this.page = page;
        this.panel = page.locator('.p-sidebar').filter({ visible: true }).filter({ hasText: 'Refer for Vocational Services' });
        this.editBtn = this.panel.getByRole('button', { name: 'Edit', exact: true });
        this.saveBtn = this.panel.getByRole('button', { name: 'Save', exact: true });
        this.closeBtn = this.panel.getByRole('button', { name: 'Close', exact: true });
        this.vouchers = this.panel.locator('input[type="radio"]');
        this.fileInput = this.panel.locator('p-fileupload input[type="file"]');
        this.auth = null;
        this.apiOrigin = null;
        this.ownDocumentId = null;   // set as soon as this test's upload returns, for the leftover cleanup
        page.on('request', (request) => {
            const authorization = request.headers().authorization;
            if (authorization && /\/api\//.test(request.url())) {
                this.auth = authorization;
                this.apiOrigin = new URL(request.url()).origin;
            }
        });
    }

    voucherLabel(name) {
        return this.panel.getByText(name, { exact: true });
    }

    fileRows(fileName) {
        return this.panel.getByRole('row').filter({ hasText: fileName });
    }

    async waitForOpen() {
        await expect(this.panel).toBeVisible();
        await expect(this.editBtn.or(this.saveBtn)).toBeVisible();
    }

    // Switches to edit mode when the case already has a saved referral
    async enterEditMode() {
        await this.waitForOpen();
        if (await this.editBtn.isVisible()) await this.editBtn.click();
        await expect(this.saveBtn).toBeVisible();
    }

    // Name of the voucher that is currently selected (SJDB / RTWSP), or null
    async selectedVoucher() {
        const checked = await this.vouchers.evaluateAll(inputs => inputs.map(i => i.checked));
        return ['SJDB', 'RTWSP'][checked.indexOf(true)] || null;
    }

    async selectVoucher(name) {
        await this.voucherLabel(name).click();
        await expect.poll(() => this.selectedVoucher(), { message: `voucher ${name} was not selected` }).toBe(name);
    }

    async attachFile(filePath) {
        await this.fileInput.setInputFiles(filePath);
        await expect(this.fileRows(path.basename(filePath))).toHaveCount(1);
    }

    /** Saves the form with the attached file; returns { referralId, document } (the uploaded document of this save). */
    async saveWithFile(fileName) {
        const saved = this.page.waitForResponse(r => ['POST', 'PUT'].includes(r.request().method())
            && /\/api\/VocationalServiceReferral$/.test(new URL(r.url()).pathname));
        const uploaded = this.page.waitForResponse(r => r.request().method() === 'POST'
            && /\/api\/CommonDocuments\/upload$/.test(new URL(r.url()).pathname));
        await this.saveBtn.click();
        const saveResponse = await saved;
        const saveBody = await saveResponse.json();
        expect(saveBody.succeeded, `Vocational referral save failed: ${JSON.stringify(saveBody.errors)}`).toBe(true);
        const uploadBody = await (await uploaded).json();
        expect(uploadBody.succeeded, `Referral file upload failed: ${JSON.stringify(uploadBody.errors)}`).toBe(true);
        const document = (uploadBody.data || []).find(d => d.fileName === fileName);
        expect(document, `${fileName} is not in the upload response`).toBeTruthy();
        expect(document.id, 'uploaded document has no id').toBeTruthy();
        this.ownDocumentId = document.id;
        expect(document.headerObjectId).toBe(saveBody.data.id);
        // a new referral (POST) and an update of the existing one (PUT) confirm differently
        const toast = saveResponse.request().method() === 'POST' ? 'Form saved successfully' : 'Form Updated successfully.';
        await expect(this.page.locator('.p-toast-message').filter({ hasText: toast })).toBeVisible();
        return { referralId: saveBody.data.id, document };
    }

    // The View button of the file row streams exactly the own document and opens it in a new tab
    async viewOwnFile(fileName, documentId) {
        const row = this.fileRows(fileName);
        await expect(row, `${fileName} must be listed once on the referral`).toHaveCount(1);
        const [stream, tab] = await Promise.all([
            this.page.waitForResponse(r => new URL(r.url()).pathname.endsWith(`/api/CommonDocuments/${documentId}/stream`)),
            this.page.context().waitForEvent('page'),
            row.locator('button[ptooltip="View"]').click(),
        ]);
        expect(stream.ok(), `document ${documentId} stream returned HTTP ${stream.status()}`).toBeTruthy();
        await tab.close();
    }

    async deleteOwnFile(fileName, documentId) {
        await this.enterEditMode();
        const row = this.fileRows(fileName);
        await expect(row, `${fileName} must be listed once on the referral`).toHaveCount(1);
        await row.locator('button[ptooltip="Delete"]').click();
        const dialog = this.page.getByRole('alertdialog').filter({ hasText: 'Do you want to delete this file?' });
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE'
                && new URL(r.url()).pathname.endsWith(`/api/CommonDocuments/${documentId}`)),
            dialog.getByRole('button', { name: 'Proceed' }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `delete of document ${documentId} failed`).toBeTruthy();
        await expect(this.page.locator('.p-toast-message').filter({ hasText: 'File successfully deleted' })).toBeVisible();
        await expect(row).toHaveCount(0);
        this.ownDocumentId = null;
    }

    // Leftover removal of the own document (only its id from the upload response is ever deleted)
    async cleanupOwnDocument() {
        const documentId = this.ownDocumentId;
        if (!documentId) return;
        if (!this.auth) await this.page.goto('/dashboard');
        const response = await this.page.request.delete(`${this.apiOrigin}/api/CommonDocuments/${documentId}`, { headers: { authorization: this.auth } });
        if (!response.ok()) console.warn(`Referral document ${documentId} cleanup: HTTP ${response.status()}`);
        this.ownDocumentId = null;
    }
}

module.exports = { ReferforVocationalServicesForm };
