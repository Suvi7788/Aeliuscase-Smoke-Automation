const { expect } = require("@playwright/test");

/**
 * Case > Legal Forms tab: the firm's court-form library (forms are addressed by display name, never "the first
 * row"; the row menu's Delete removes the LIBRARY form and is never used here).
 * Creating a court form: fill from case data (Merge), complete the required form fields, Save (temporary file),
 * then 'Finalize and Send to Case Docs', which files it as a case document (Doc ID CF-<id>).
 */
class LegalFormsSection {
    constructor(page) {
        this.page = page;
        this.tabPanel = page.getByRole('tabpanel', { name: /Legal Forms/ });
        this.formViewer = page.locator('.pdf-viewer-wrapper');
        this.mergeButton = page.getByRole('button', { name: 'Merge' });
        this.saveButton = page.getByRole('button', { name: 'Save', exact: true });
        this.finalizeToDocsButton = page.getByRole('button', { name: 'Finalize and Send to Case Docs' });
    }

    async waitForList() {
        await expect(this.tabPanel.locator('button[ptooltip="Options"]').first()).toBeVisible({ timeout: 30000 });
    }

    formRow(name) {
        return this.tabPanel.locator('tbody tr').filter({ has: this.page.getByRole('cell', { name, exact: true }) });
    }

    /** Opens the court form for `name`, fills it from the case (first date of injury) and returns once rendered. */
    async openAndMerge(name) {
        await expect(this.formRow(name)).toHaveCount(1);
        await this.formRow(name).locator('button:has(.pi-file-plus)').click();
        await expect(this.page.getByText(`Set Data to Auto Fill Form - ${name}`)).toBeVisible({ timeout: 30000 });
        await this.page.getByText('Date of Injury :').locator('xpath=following::p-dropdown[1]').click();
        await this.page.getByRole('option').first().click();
        await expect(this.mergeButton).toBeEnabled();
        const rendered = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/LegalFormPdf\/Render$/i.test(new URL(r.url()).pathname));
        await this.mergeButton.click();
        const response = await rendered;
        expect(response.ok(), `POST LegalFormPdf/Render returned HTTP ${response.status()}`).toBeTruthy();
        await expect(this.formViewer).toBeVisible({ timeout: 30000 });
        await expect(this.saveButton).toBeVisible();
    }

    field(name) {
        return this.formViewer.locator(`[name*="${name}"]`);
    }

    /** Completes the fields the form requires before it can be saved; the declarant carries a unique marker. */
    async fillRequiredFields(required, { declarant, applicantLastName }) {
        await this.field(required.hearingRadioGroup).nth(required.hearingOptionIndex).check();
        await this.field(required.declarantName).fill(declarant);
        const lastName = this.field(required.applicantLastName).first();
        if (!(await lastName.inputValue()).trim()) await lastName.fill(applicantLastName);
        await expect(this.formViewer.locator(':invalid')).toHaveCount(0);
    }

    /** Saves the filled form (temporary save) and returns the saved file name. */
    async save() {
        const saved = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/LegalFormPdf\/Save$/i.test(new URL(r.url()).pathname));
        await this.saveButton.click();
        const response = await saved;
        expect(response.ok(), `POST LegalFormPdf/Save returned HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json();
        expect(body.succeeded, 'court form save did not succeed').toBe(true);
        await expect(this.finalizeToDocsButton).toBeVisible({ timeout: 30000 });
        return body.data.tempFileName;
    }

    /** Files the saved form to the case documents; returns the new case document's Doc ID (CF-<id>). */
    async finalizeToCaseDocs() {
        const finalized = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/LegalFormPdf\/Finalize$/i.test(new URL(r.url()).pathname));
        await this.finalizeToDocsButton.click();
        const response = await finalized;
        expect(response.ok(), `POST LegalFormPdf/Finalize returned HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json();
        expect(body.succeeded, 'court form finalize did not succeed').toBe(true);
        return `CF-${body.data}`;
    }

    /** Read-only: opens the form from the row menu ('View Form'). */
    async viewForm(name) {
        await expect(async () => {
            await this.formRow(name).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await this.page.getByRole('menuitem', { name: 'View Form' }).click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
        await expect(this.page.locator('button[ptooltip="Click to download document"]')).toBeVisible({ timeout: 30000 });
    }
}
module.exports = { LegalFormsSection };
