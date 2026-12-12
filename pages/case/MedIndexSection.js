const { expect } = require("@playwright/test");

/** mm/dd/yyyy, the format of the exam date pickers */
const formatDate = d => `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;

/**
 * Case > Med Index tab. An exam can only be added once the case has a Medical Provider party.
 * Exams are identified by their unique Requestor text (tests/utils/medIndexSetup.js); nothing here acts on
 * "the first row".
 */
class MedIndexSection {
    constructor(page) {
        this.page = page;
        this.tabPanel = page.getByRole('tabpanel', { name: /Med Index/ });
        this.addMedIndexBtn = this.tabPanel.locator('button[ptooltip="Create Exam"]');
        this.medicalDropdown = page.locator('p-dropdown[formcontrolname="medical"]');
        this.examDateInput = page.locator('p-calendar[formcontrolname="examDate"] input');
        this.serveDateInput = page.locator('p-calendar[formcontrolname="serveDate"] input');
        this.requestorInput = page.locator('input[formcontrolname="requestor"]');
        this.statusInput = page.locator('input[formcontrolname="status"]');
    }

    formToolbar(title) {
        return this.page.getByRole('toolbar').filter({ has: this.page.getByRole('heading', { name: title }) });
    }

    row(requestor) {
        return this.tabPanel.locator('tbody tr').filter({ hasText: requestor });
    }

    async waitForTab() {
        await expect(this.addMedIndexBtn).toBeVisible({ timeout: 30000 });
    }

    async typeDate(input, date) {
        await input.click();
        await input.pressSequentially(formatDate(date));
        await this.page.keyboard.press('Tab');
        await expect(input).toHaveValue(formatDate(date));
    }

    /**
     * Personal Injury / Civil / Employment Law exams also require Yes/No answers (Lien, Covered by Insurance, Received
     * Bill, Received Records; select buttons, invalid until answered). WCAB exams have none.
     */
    async answerRequiredChoices(count, answer) {
        const choices = this.page.locator('p-selectbutton').filter({ visible: true });
        await expect(choices, 'required Yes/No questions on the exam form').toHaveCount(count);
        for (let i = 0; i < count; i++) {
            await choices.nth(i).locator('.p-button', { hasText: new RegExp(`^\\s*${answer}\\s*$`) }).click();
        }
        await expect(this.page.locator('p-selectbutton.ng-invalid').filter({ visible: true })).toHaveCount(0);
    }

    /**
     * Creates an exam for the medical provider whose name contains `provider`, with a unique requestor.
     * requiredChoices: { count, answer } of the case type's required Yes/No questions (none on WCAB).
     */
    async createOwnExam(provider, requestor, { requiredChoices } = {}) {
        await this.addMedIndexBtn.click();
        await expect(this.formToolbar('New Exam')).toBeVisible();
        await this.medicalDropdown.click();
        await this.page.getByRole('option').filter({ hasText: provider }).first().click();
        const today = new Date();
        const serve = new Date(); serve.setDate(serve.getDate() + 2);
        await this.typeDate(this.examDateInput, today);
        await this.typeDate(this.serveDateInput, serve);
        await this.requestorInput.fill(requestor);
        await expect(this.requestorInput, 'requestor accepted (letters only)').not.toHaveClass(/ng-invalid/);
        if (requiredChoices) await this.answerRequiredChoices(requiredChoices.count, requiredChoices.answer);
        const saved = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseMedindex\/AddCaseMedindex$/i.test(new URL(r.url()).pathname));
        await this.formToolbar('New Exam').getByRole('button', { name: 'Save' }).click();
        const response = await saved;
        expect(response.ok(), `POST AddCaseMedindex returned HTTP ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'exam create did not succeed').toBe(true);
        await expect(this.row(requestor)).toHaveCount(1, { timeout: 30000 });
    }

    async updateOwnExamStatus(requestor, status) {
        await expect(this.row(requestor)).toHaveCount(1);
        await expect(async () => {
            await this.row(requestor).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await this.page.getByRole('menuitem', { name: 'Edit Exam' }).click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
        await expect(this.formToolbar('Edit Exam')).toBeVisible();
        await expect(this.requestorInput).toHaveValue(requestor);
        await this.statusInput.fill(status);
        const saved = this.page.waitForResponse(r => r.request().method() === 'PUT' && /\/api\/CaseMedindex\/UpdateMedIndex$/i.test(new URL(r.url()).pathname));
        await this.formToolbar('Edit Exam').getByRole('button', { name: 'Save' }).click();
        const response = await saved;
        expect(response.ok(), `PUT UpdateMedIndex returned HTTP ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'exam update did not succeed').toBe(true);
        await expect(this.row(requestor)).toContainText(status, { timeout: 30000 });
    }

    async deleteOwnExam(requestor) {
        await expect(this.row(requestor)).toHaveCount(1);
        await this.row(requestor).locator('button:has(.pi-trash)').click();
        const dialog = this.page.getByRole('alertdialog').filter({ hasText: 'Are you sure you want to delete this record?' });
        await expect(dialog).toBeVisible();
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/CaseMedindex\/\d+$/i.test(new URL(r.url()).pathname));
        await dialog.getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok(), `DELETE CaseMedindex returned HTTP ${response.status()}`).toBeTruthy();
        await expect(this.row(requestor)).toHaveCount(0, { timeout: 30000 });
    }

    /** Reloads the case, reopens Med Index and returns the row of the exam (for count / content checks). */
    async reopen(caseTabs) {
        await this.page.reload();
        await caseTabs.open('medIndex');
        await this.waitForTab();
    }
}

module.exports = MedIndexSection;
