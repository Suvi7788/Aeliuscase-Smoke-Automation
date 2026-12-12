const path = require("path");
const { expect } = require("@playwright/test");
const { DocumentPreviewComponent } = require("../documents/components/documentPreview.component");

/**
 * Case > Docs tab.
 * Every action is scoped to documents the test uploaded itself: each test uses one unique tag that every
 * file it uploads or creates carries in its name (tests/utils/caseDocSetup.js). The list is narrowed to that
 * tag with the tab's search box (the table is a virtual scroller that re-renders, so rows are never scrolled to)
 * and each document is then addressed by its Doc ID. Nothing here acts on "the first row".
 */
class CaseDocsSection {
    constructor(page) {
        this.page = page;
        this.addDocsBtn = page.locator('button[ptooltip="Add Documents"]');
        this.tabPanel = page.getByRole('tabpanel').filter({ has: this.addDocsBtn });
        this.docRows = this.tabPanel.locator('tbody tr').filter({ hasText: /Doc ID:/ });
        this.uploadDialog = page.getByRole('dialog').filter({ hasText: 'File Upload' });
        this.selectedDocsDialog = page.getByRole('dialog').filter({ hasText: 'Selected Documents' });
        this.mergeDocumentsBtn = this.tabPanel.getByRole('button', { name: 'Merge Documents' });
        this.downloadAsZipBtn = this.tabPanel.getByRole('button', { name: 'Download as Zip' });
        this.saveAllBtn = this.tabPanel.getByRole('button', { name: 'Save All' });
        this.searchBox = this.tabPanel.getByRole('textbox', { name: 'Search Documents' });
        this.searchText = null;
        this.preview = new DocumentPreviewComponent(page);
    }

    // The list has loaded: its rows, or 'Case Documents (0)' on a case without documents
    async waitForList() {
        await expect(this.addDocsBtn).toBeVisible();
        const empty = this.tabPanel.getByText(/^\s*Case Documents \(0\)\s*$/);
        await expect(this.docRows.first().or(empty)).toBeVisible({ timeout: 30000 });
    }

    /** Narrows the list to documents whose name contains `text` (server-side search, POST /api/CaseDocs). */
    async search(text) {
        const searched = this.page.waitForResponse(r => r.request().method() === 'POST'
            && /\/api\/CaseDocs$/i.test(new URL(r.url()).pathname)
            && (r.request().postDataJSON() || {}).searchText === text);
        await this.searchBox.fill(text);
        await this.searchBox.press('Enter');
        expect((await searched).ok(), `document search for ${text} failed`).toBeTruthy();
        this.searchText = text;
    }

    /** Reloads the case, reopens the Docs tab and repeats the current search. */
    async reopen(caseTabs) {
        await this.page.reload();
        await caseTabs.open('documents');
        await this.waitForList();
        if (this.searchText) await this.search(this.searchText);
    }

    row(docId) {
        return this.docRows.filter({ hasText: new RegExp(`Doc ID:\\s*${docId}(?!\\d)`) });
    }

    /** Doc IDs of rows whose file name is exactly `name` and that were uploaded by the automation user. */
    async ownDocIds(name) {
        return this.docRows.evaluateAll((rows, wanted) => rows
            .filter(r => (r.querySelector('input[placeholder="File Name"]') || {}).value === wanted
                && /Uploaded By automation user/.test(r.textContent))
            .map(r => (r.textContent.match(/Doc ID:\s*([A-Z]+-\d+)/) || [])[1]), name);
    }

    /** Waits for exactly one own document named `name` and returns its Doc ID. */
    async ownDocId(name) {
        await expect.poll(() => this.ownDocIds(name), { message: `own document ${name}`, timeout: 30000 }).toHaveLength(1);
        return (await this.ownDocIds(name))[0];
    }

    /**
     * Uploads the given uniquely named files in one batch, narrows the list to `tag` (contained in every
     * file name) and returns their Doc IDs, in the same order.
     */
    async uploadOwnDocuments(filePaths, tag) {
        const names = filePaths.map(f => path.basename(f, path.extname(f)));
        await this.addDocsBtn.click();
        await expect(this.uploadDialog).toBeVisible();
        const [chooser] = await Promise.all([
            this.page.waitForEvent('filechooser'),
            this.uploadDialog.getByText('Click to upload').click(),
        ]);
        await chooser.setFiles(filePaths);
        // A file whose name already exists on the case is ignored by the app, so each must be listed here
        for (const f of filePaths) await expect(this.uploadDialog).toContainText(path.basename(f));
        const recorded = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseDocs\/Upload\/Record$/i.test(new URL(r.url()).pathname));
        await this.uploadDialog.getByRole('button', { name: 'Start Upload' }).click();
        const response = await recorded;
        expect(response.ok(), `POST /api/CaseDocs/Upload/Record returned HTTP ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'case document upload was not recorded').toBe(true);
        await this.acknowledgeReceivedDateReminder();
        await expect(this.uploadDialog).toBeHidden();
        await this.search(tag);
        const ids = [];
        for (const name of names) ids.push(await this.ownDocId(name));
        return ids;
    }

    async uploadOwnDocument(filePath, tag) {
        return (await this.uploadOwnDocuments([filePath], tag))[0];
    }

    /** After an upload the app shows a modal 'Reminder' that the received date defaults to the upload date. */
    async acknowledgeReceivedDateReminder() {
        const reminder = this.page.getByRole('alertdialog').filter({ hasText: 'The received date for this upload' });
        await reminder.waitFor({ timeout: 15000 }).catch(() => {});
        if (await reminder.isVisible()) {
            await reminder.getByRole('button', { name: /Ok/ }).click();
            await expect(reminder).toBeHidden();
        }
    }

    async focusRow(docId) {
        await expect(this.row(docId)).toHaveCount(1);
    }

    /** Clicks a control of the row; the list can re-render under a click (e.g. after a save), so retry. */
    async clickInRow(docId, selector) {
        await expect(async () => {
            await this.focusRow(docId);
            await this.row(docId).locator(selector).first().click({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    async rowMenu(docId, item) {
        await expect(async () => {
            await this.focusRow(docId);
            await this.row(docId).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await this.page.getByRole('menuitem', { name: item }).click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
    }

    /** Type / Category / Sub Category dropdowns of the row (in that order). */
    async setDocInfo(docId, { type, category, subCategory }) {
        const dropdowns = this.row(docId).locator('p-dropdown');
        for (const [i, value] of [[0, type], [1, category], [2, subCategory]]) {
            if (!value) continue;
            await this.clickInRow(docId, `p-dropdown >> nth=${i}`);
            await this.page.getByRole('option', { name: value, exact: true }).click();
            await expect(dropdowns.nth(i)).toHaveText(value);
        }
    }

    async expectDocInfo(docId, { type, category, subCategory }) {
        const dropdowns = this.row(docId).locator('p-dropdown');
        for (const [i, value] of [[0, type], [1, category], [2, subCategory]]) {
            if (value) await expect(dropdowns.nth(i)).toHaveText(value);
        }
    }

    async expectChangesSaved() {
        await expect(this.page.getByRole('alert').filter({ hasText: 'Document changes saved successfully' }).first()).toBeVisible({ timeout: 30000 });
    }

    async saveRow(docId) {
        await this.clickInRow(docId, 'button[ptooltip="Click to Save"]');
        await this.expectChangesSaved();
    }

    async saveAll() {
        await expect(this.saveAllBtn).toBeEnabled();
        await this.saveAllBtn.click();
        await this.expectChangesSaved();
        await expect(this.saveAllBtn).toBeDisabled();
    }

    async previewOwn(docId) {
        await this.rowMenu(docId, 'Preview Document');
        await this.preview.expectLoaded(true);
    }

    async downloadOwn(docId, name) {
        const downloaded = this.page.waitForEvent('download');
        await this.rowMenu(docId, 'Download to PC');
        const download = await downloaded;
        expect(download.suggestedFilename()).toBe(`${name}.pdf`);
        expect(await download.failure()).toBeNull();
    }

    async selectOwn(docIds) {
        for (const docId of docIds) {
            await this.clickInRow(docId, '.p-checkbox-box');
            await expect(this.row(docId).locator('.p-checkbox-box').first()).toHaveClass(/p-highlight/);
        }
    }

    async expectSelectedDocs(names) {
        await expect(this.selectedDocsDialog).toBeVisible();
        await expect(this.selectedDocsDialog.locator('tbody tr')).toHaveCount(names.length);
        for (const name of names) await expect(this.selectedDocsDialog).toContainText(`${name}.pdf`);
    }

    /** Merges the selected own documents into a new document named `mergedName`, keeping the originals. Returns its Doc ID. */
    async mergeOwn(docIds, names, mergedName) {
        await this.selectOwn(docIds);
        await this.mergeDocumentsBtn.click();
        await this.expectSelectedDocs(names);
        await this.selectedDocsDialog.getByRole('textbox').first().fill(mergedName);
        const keepOriginals = this.selectedDocsDialog.getByRole('radio').first();
        await expect(this.selectedDocsDialog.getByText('Create new document (Keep originals)')).toBeVisible();
        await keepOriginals.check();
        const merged = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseDocs\/Merge$/i.test(new URL(r.url()).pathname));
        await this.selectedDocsDialog.getByRole('button', { name: 'Merge', exact: true }).click();
        const response = await merged;
        expect(response.ok(), `POST /api/CaseDocs/Merge returned HTTP ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'merge did not succeed').toBe(true);
        return this.ownDocId(mergedName);
    }

    async downloadOwnAsZip(docIds, names) {
        await this.selectOwn(docIds);
        await this.downloadAsZipBtn.click();
        await this.expectSelectedDocs(names);
        const downloaded = this.page.waitForEvent('download');
        await this.selectedDocsDialog.getByRole('button', { name: 'Download as ZIP' }).click();
        const download = await downloaded;
        expect(download.suggestedFilename()).toMatch(/\.zip$/);
        expect(await download.failure()).toBeNull();
        await expect(this.page.getByRole('alert').filter({ hasText: 'The ZIP file is successfully downloaded' }).first()).toBeVisible({ timeout: 30000 });
    }

    /**
     * `fileName` (stored file, with extension) is named by the confirm dialog; it defaults to `${name}.pdf`.
     * It may be a RegExp source matching the stored name exactly when the app renames the file (see createLegalForm).
     */
    async deleteOwn(docId, name, fileName = `${name}.pdf`) {
        await this.clickInRow(docId, 'button[ptooltip="Delete"]');
        const dialog = this.page.getByRole('alertdialog').filter({ hasText: 'Confirm Delete Request' });
        const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const file = fileName instanceof RegExp ? fileName.source : escape(fileName);
        await expect(dialog).toContainText(new RegExp(`delete file - ${escape(docId)} - ${file}\\?`));
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/CaseDocs$/i.test(new URL(r.url()).pathname));
        await dialog.getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok(), `DELETE /api/CaseDocs returned HTTP ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'case document delete did not succeed').toBe(true);
        await expect(this.row(docId)).toHaveCount(0, { timeout: 30000 });
    }
}
module.exports = { CaseDocsSection };
