const { expect } = require("@playwright/test");

/**
 * Case > Letters tab: letter templates grouped by category, with the letters composed from each template
 * listed under it. Templates are addressed by name (data/letterData.json), never "the first row".
 * Composed letters are only ever downloaded or deleted when the test composed them itself.
 */
class LettersSection {
    constructor(page) {
        this.page = page;
        this.tabPanel = page.getByRole('tabpanel', { name: /Letters/ });
        this.composedRows = this.tabPanel.locator('tr').filter({ has: page.locator('button[ptooltip="Click to delete letter"]') });
        this.generatingForm = page.getByRole('heading', { name: 'Generating Form...' });
    }

    async waitForList() {
        await expect(this.tabPanel.getByRole('row').filter({ has: this.page.locator('button[ptooltip="Options"]') }).first()).toBeVisible({ timeout: 30000 });
    }

    templateRow(name) {
        return this.tabPanel.getByRole('row').filter({ hasText: name }).filter({ has: this.page.locator('button[ptooltip="Options"]') }).first();
    }

    async templateMenu(name, item) {
        await expect(async () => {
            await this.templateRow(name).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await this.page.getByRole('menuitem', { name: item }).click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
    }

    async composedRowTexts() {
        return this.composedRows.evaluateAll(rows => rows.map(r => r.innerText.replace(/\s+/g, ' ').trim()));
    }

    composedRow(text) {
        return this.composedRows.filter({ hasText: text });
    }

    /**
     * Composes a letter from `template` with a unique `subject` for the case's first injury and returns the
     * text of the new composed-letter row (authored by the automation user, not present before).
     */
    async composeOwnLetter(template, subject) {
        const before = await this.composedRowTexts();
        const fields = this.page.waitForResponse(r => /\/api\/CaseLetters\/Fields/i.test(r.url()), { timeout: 60000 });
        await this.templateMenu(template, 'Compose a new letter');
        const fieldsResponse = await fields;
        expect(fieldsResponse.ok(), `Compose ${template}: GET /api/CaseLetters/Fields returned HTTP ${fieldsResponse.status()}`).toBeTruthy();
        const title = this.page.getByText(`Compose Letter - ${template}`);
        await expect(title).toBeVisible();
        await expect(this.generatingForm).toBeHidden({ timeout: 60000 });
        await this.page.getByText('Fill Subject :').locator('xpath=following::input[1]').fill(subject);
        const doi = this.page.getByText('Date of Injury :').locator('xpath=following::p-multiselect[1]');
        await doi.click();
        await this.page.getByRole('option').first().click();
        await this.page.keyboard.press('Escape');
        await expect(doi).not.toContainText('Select DOI');
        const saveBtn = title.locator('xpath=following::button[normalize-space()="Save"][1]');
        await expect(saveBtn).toBeEnabled();
        const saved = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseLetters\/Save$/i.test(new URL(r.url()).pathname));
        await saveBtn.click();
        // Optional template fields left empty -> the app asks for confirmation
        const unfilled = this.page.getByRole('alertdialog').filter({ hasText: 'Proceed with unfilled data' });
        await unfilled.waitFor({ timeout: 10000 }).catch(() => {});
        if (await unfilled.isVisible()) await unfilled.getByRole('button', { name: /Yes/ }).click();
        const response = await saved;
        expect(response.ok(), `Compose ${template}: POST /api/CaseLetters/Save returned HTTP ${response.status()}`).toBeTruthy();
        await expect(this.page.getByRole('alert').filter({ hasText: 'Letter Saved Successfully' }).first()).toBeVisible({ timeout: 30000 });
        let added = [];
        await expect.poll(async () => {
            added = (await this.composedRowTexts()).filter(t => !before.includes(t) && /automation user/i.test(t));
            return added.length;
        }, { message: 'new composed letter by the automation user', timeout: 30000 }).toBe(1);
        return added[0];
    }

    async downloadOwnLetter(rowText) {
        const row = this.composedRow(rowText);
        await expect(row).toHaveCount(1);
        const fetched = this.page.waitForResponse(r => /\/api\/FileHandling\/GetFirmDoc\?/i.test(r.url()));
        const downloaded = this.page.waitForEvent('download').catch(() => null);
        await row.locator('[ptooltip="Click to download this document"]').click();
        const response = await fetched;
        expect(response.ok(), `composed letter file request returned HTTP ${response.status()}`).toBeTruthy();
        const download = await downloaded;
        expect(download, 'no download started').toBeTruthy();
        expect(await download.failure()).toBeNull();
    }

    async deleteOwnLetter(rowText) {
        const row = this.composedRow(rowText);
        await expect(row).toHaveCount(1);
        await row.locator('button[ptooltip="Click to delete letter"]').click();
        await this.page.locator('.p-confirm-dialog-accept').click();
        await expect(this.composedRow(rowText)).toHaveCount(0, { timeout: 30000 });
    }

    async expectOwnLetterCount(rowText, caseTabs, count) {
        await this.page.reload();
        await caseTabs.open('letters');
        await this.waitForList();
        await expect(this.composedRow(rowText)).toHaveCount(count, { timeout: 30000 });
    }

    /** Read-only: downloads the template file itself. */
    async downloadTemplate(name) {
        const fetched = this.page.waitForResponse(r => /\/api\/FileHandling\/GetFirmDoc\?/i.test(r.url()));
        const downloaded = this.page.waitForEvent('download').catch(() => null);
        await this.templateMenu(name, 'Download the Letter');
        const response = await fetched;
        expect(response.ok(), `template ${name} file request returned HTTP ${response.status()}`).toBeTruthy();
        const download = await downloaded;
        expect(download, 'no download started').toBeTruthy();
        expect(download.suggestedFilename()).toBe(name);
        expect(await download.failure()).toBeNull();
        await expect(this.page.getByText(`${name} is downloaded successfully`)).toBeVisible();
    }

    /** Read-only: opens the template preview (pdf viewer with a 'Word' download option). */
    async viewTemplate(name) {
        const preview = this.page.waitForResponse(r => /\/api\/FileHandling\/GetFirmDocFile\?/i.test(r.url()), { timeout: 30000 });
        await this.templateMenu(name, 'View the Letter Template');
        const response = await preview;
        expect(response.ok(), `template ${name} preview file request returned HTTP ${response.status()}`).toBeTruthy();
        await expect(this.page.getByRole('button', { name: 'Word' })).toBeVisible({ timeout: 30000 });
        await expect(this.page.locator('iframe[title="ng2-pdfjs-viewer"]')).toBeVisible();
    }
}
module.exports = { LettersSection };
