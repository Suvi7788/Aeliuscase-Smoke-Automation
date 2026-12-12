const { expect } = require('@playwright/test');
const { resolveCaseNo } = require('../../config/testCase');

const AUTOMATION_UPLOADER = 'automation user';

/**
 * Firm document inboxes (List Unassigned / List Extracts).
 *
 * The inboxes are shared by the whole firm and contain real documents uploaded by other users, so tests never act
 * on "the first row". Every action is scoped to ONE automation-owned document, identified by its Doc ID:
 * uploaded by the automation account AND named after the automation fixture (testUnassigned_ / testBatchscan_).
 * If no such document exists, one is uploaded first.
 */
class DocumentList {
    /** @param {'unassigned'|'extract'} kind */
    constructor(page, kind) {
        this.page = page;
        this.kind = kind;
        this.fixture = kind === 'unassigned' ? 'tests/fixtures/testUnassigned.pdf' : 'tests/fixtures/testBatchscan.pdf';
        this.namePrefix = kind === 'unassigned' ? 'testUnassigned_' : 'testBatchscan_';
        this.listItem = kind === 'unassigned' ? 'List Unassigned' : 'List Extracts';
        this.uploadItem = kind === 'unassigned' ? 'Upload Unassigned' : 'Upload Batchscan';
    }

    // Document menu -> item. The submenu sometimes does not open on the first click (or closes again when it was
    // already open): retry until the item has been clicked
    async openMenu(item) {
        const menuItem = this.page.getByRole('menuitem', { name: item });
        await expect(async () => {
            if (!await menuItem.isVisible()) await this.page.getByRole('menuitem', { name: 'Document' }).click({ timeout: 5000 });
            await menuItem.click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
    }

    async openList() {
        await this.openMenu(this.listItem);
        // the list has loaded once document rows (or the empty message) are shown
        await expect(this.page.getByRole('row').filter({ hasText: /Doc ID:/ }).first()
            .or(this.page.getByText(/No (records|documents)/i).first())).toBeVisible({ timeout: 30000 });
    }

    // Doc IDs of automation-owned documents in list order (newest first)
    async ownDocIds() {
        return this.page.getByRole('row').filter({ hasText: /Doc ID:/ }).evaluateAll((rows, { uploader, prefix }) =>
            rows.filter(r => new RegExp(`Uploaded By :\\s*${uploader},`).test(r.textContent)
                && [...r.querySelectorAll('input')].some(i => i.value.startsWith(prefix)))
                .map(r => (r.textContent.match(/Doc ID:\s*([A-Z]+-\d+)/) || [])[1])
                .filter(Boolean),
        { uploader: AUTOMATION_UPLOADER, prefix: this.namePrefix });
    }

    async upload() {
        await this.openMenu(this.uploadItem);
        await this.page.locator('input[type="file"]').first().setInputFiles(this.fixture);
        if (this.kind === 'unassigned') {
            await Promise.all([
                this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/ListUnassigned\/UploadFile/i.test(r.url()) && r.ok()),
                this.page.getByRole('button', { name: 'Start Upload' }).click(),
            ]);
        } else {
            await expect(this.page.getByText('Document uploaded successfully.')).toBeVisible();
            await this.page.getByRole('button', { name: 'Scan', exact: true }).click();
            await expect(this.page.getByText('Scanning....Please Wait....')).toBeHidden({ timeout: 60000 });
        }
    }

    /** Opens the list and returns the Doc ID of the newest automation-owned document, uploading one if needed */
    async ownDocument() {
        await this.openList();
        let ids = await this.ownDocIds();
        if (ids.length === 0) {
            await this.upload();
            await this.openList();
            await expect.poll(() => this.ownDocIds(), { timeout: 30000 }).not.toEqual([]);
            ids = await this.ownDocIds();
        }
        return ids[0];
    }

    row(docId) {
        return this.page.getByRole('row').filter({ hasText: new RegExp(`Doc ID:\\s*${docId}(?!\\d)`) });
    }

    async expectListed(docId) {
        await expect(this.row(docId)).toHaveCount(1);
    }

    async expectNotListed(docId) {
        await expect(this.row(docId)).toHaveCount(0);
    }

    // Options -> menu item of the identified document
    async rowMenu(docId, item) {
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) {
                await this.row(docId).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            }
            await menuItem.click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
    }

    // Select the case in the document's own 'Select a Case' autocomplete (main case only, not sub-cases)
    async selectCase(docId, caseNo) {
        const resolved = resolveCaseNo(caseNo);
        await this.row(docId).getByRole('combobox', { name: 'Select a Case' }).fill(resolved);
        await this.page.getByRole('option', { name: new RegExp(`^${resolved}\\s`) }).click();
    }

    // Type / Category / Sub Category dropdowns of the document row (in that order)
    async selectInfo(docId, { type, category, subCategory }) {
        const dropdowns = this.row(docId).locator('p-dropdown');
        for (const [i, value] of [[0, type], [1, category], [2, subCategory]]) {
            if (!value) continue;
            await dropdowns.nth(i).click();
            await this.page.getByRole('option', { name: value, exact: true }).click();
        }
    }

    // Save the document row; the document is then filed to the case and leaves the inbox
    async saveAndExpectFiled(docId) {
        await this.row(docId).locator('button[ptooltip="Click to Save"]').click();
        // filing is processed server-side and its toast can take longer than the default expect timeout
        await expect(this.page.getByRole('alert').filter({ hasText: 'assigned successfully' }).first()).toBeVisible({ timeout: 30000 });
        await this.expectNotListed(docId);
    }

    async delete(docId, successText) {
        await this.row(docId).locator('button[ptooltip="Delete"]').click();
        await this.page.getByRole('button', { name: /Proceed/ }).click();
        await expect(this.page.getByRole('alert').filter({ hasText: successText }).first()).toBeVisible({ timeout: 30000 });
        await this.expectNotListed(docId);
    }

    async selectRow(docId) {
        await this.row(docId).locator('.p-checkbox-box').first().click();
    }
}

module.exports = { DocumentList };
