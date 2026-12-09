const { expect } = require("@playwright/test");

/**
 * Edit Case sidebar ('Case Details'). Keeps the case record the page loaded (GET /api/Case/<id>) so a save can
 * leave every field it did not mean to change as stored: the form pre-fills ADJ Number from the injury even when
 * the case has none, and saving it unchanged would write that value to the case.
 */
class CaseEdit {
    constructor(page) {
        this.page = page;
        this.form = page.locator('.p-sidebar').filter({ visible: true }).filter({ hasText: 'Case Details' });
        this.otherStaff = this.form.locator("[formcontrolname='caseOtherStaffName'] input");
        this.adjNumber = this.form.locator("input[formcontrolname='adjNumber']");
        this.saveBtn = this.form.getByRole('button', { name: 'Save', exact: true });
        this.successMessage = page.locator('.p-toast-message').filter({ hasText: 'case updated' });
        this.caseRecord = null;
        page.on('response', async (response) => {
            if (response.request().method() !== 'GET' || !/\/api\/Case\/\d+$/.test(new URL(response.url()).pathname)) return;
            const body = await response.json().catch(() => null);
            if (body && body.data) this.caseRecord = body.data;
        });
    }

    async expectOpen() {
        await expect(this.form).toBeVisible();
        await expect.poll(() => this.caseRecord !== null, { message: 'case record was not loaded' }).toBe(true);
    }

    async otherStaffValue() {
        return this.otherStaff.inputValue();
    }

    async setOtherStaff(name) {
        await this.otherStaff.fill(name.split(' ')[0]);
        await this.page.locator('.p-autocomplete-panel li').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).click();
        await expect(this.otherStaff).toHaveValue(name);
    }

    async clearOtherStaff() {
        await this.otherStaff.fill('');
        await expect(this.otherStaff).toHaveValue('');
    }

    // Saves (PUT /api/CaseFile) and returns the saved case; keeps the stored ADJ Number when the case has none
    async saveCaseEdit() {
        if (!this.caseRecord.adjNumber && await this.adjNumber.inputValue()) await this.adjNumber.fill('');
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'PUT' && /\/api\/CaseFile$/.test(new URL(r.url()).pathname)),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(body.succeeded, `case save failed: ${JSON.stringify(body.errors)}`).toBe(true);
        await expect(this.form).toBeHidden();
        return body.data;
    }

    async verifyCaseEditSuccess() {
        await expect(this.successMessage).toBeVisible();
    }
}

module.exports = CaseEdit;
