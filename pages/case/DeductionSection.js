const { expect } = require("@playwright/test");
const SettlementSection = require("./SettlementSection");

/**
 * Settlements -> Deduction sub-panel. Records are identified by their unique description (never by position);
 * edit/delete also check the id shown in the confirmation.
 */
class DeductionSection {
    constructor(page) {
        this.page = page;
        this.settlement = new SettlementSection(page);
        this.title = page.locator('span:not(.p-button-label)', { hasText: /^Deductions \(\d+\)$/ });
        this.newDeductionBtn = page.getByRole('button', { name: 'New Deduction' });
        // the add / view / edit form is a sidebar holding the description field
        this.form = page.locator('.p-sidebar').filter({ has: page.locator('textarea[formcontrolname="description"]') });
    }

    row(description) {
        return this.page.getByRole('row').filter({ hasText: description });
    }

    async open() {
        await this.settlement.openDeduction();
        await expect(this.title).toBeVisible();
    }

    // Reload, reopen the settlement panel and the Deduction list (persistence checks)
    async reopen() {
        await this.page.reload();
        await this.settlement.openFromCase();
        await this.open();
    }

    async createOwnDeduction(description, amount) {
        await this.newDeductionBtn.click();
        await expect(this.form).toBeVisible();
        await this.form.locator('input[formcontrolname="amount"]').fill(amount);
        await this.form.locator('input[formcontrolname="payment"]').fill('0');
        await this.form.locator('input[formcontrolname="adjustment"]').fill('0');
        await this.form.locator('textarea[formcontrolname="description"]').fill(description);
        const body = await this.save('POST', /\/api\/Settlements\/AddNewSettlementsDeductionCost$/, 'Deduction Cost added successfully');
        await expect(this.row(description)).toHaveCount(1);
        return body.data;
    }

    async save(method, api, toast) {
        const invalid = await this.form.locator('[formcontrolname].ng-invalid').evaluateAll(es => es.map(e => e.getAttribute('formcontrolname')));
        expect(invalid, `Deduction form has invalid fields: ${invalid.join(', ')}`).toEqual([]);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === method && api.test(new URL(r.url()).pathname)),
            this.form.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `Deduction save failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(this.page.locator('div.p-toast-detail', { hasText: toast }).first()).toBeVisible();
        await expect(this.form).toBeHidden();
        return body;
    }

    async expectOwnDeduction(description, amount) {
        await expect(this.row(description)).toHaveCount(1);
        await expect(this.row(description)).toContainText(SettlementSection.money(amount));
    }

    // Options -> item on the own row; the list refreshes after changes, so retry until the form is open
    async openMenuItem(description, item) {
        await expect(this.row(description)).toHaveCount(1);
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) await this.row(description).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await menuItem.click({ timeout: 3000 });
            await expect(this.form).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    // View shows the saved values read-only
    async viewOwnDeduction(description, amount) {
        await this.openMenuItem(description, 'View Deduction Cost');
        const desc = this.form.locator('textarea[formcontrolname="description"]');
        await expect(desc).toHaveValue(description);
        await expect(desc).toBeDisabled();
        await expect.poll(async () => Number((await this.form.locator('input[formcontrolname="amount"]').inputValue()).replace(/[^\d.]/g, '')))
            .toBe(Number(amount));
        await this.form.getByRole('button', { name: /Close/ }).first().click();
        await expect(this.form).toBeHidden();
    }

    async editOwnDeduction(description, newAmount) {
        await this.openMenuItem(description, 'Edit Deduction Cost');
        await expect(this.form.locator('textarea[formcontrolname="description"]')).toHaveValue(description);
        await this.form.locator('input[formcontrolname="amount"]').fill(newAmount);
        await this.save('PUT', /\/api\/Settlements\/UpdateSettlementsDeductionCost$/, 'Deduction Cost updated successfully');
    }

    async expectNoDeduction(description) {
        await expect(this.row(description)).toHaveCount(0);
    }

    async deleteOwnDeduction(description, id) {
        await expect(this.row(description)).toHaveCount(1);
        await this.row(description).locator('button[ptooltip="Delete Deduction Cost"]').click();
        const confirm = this.page.getByRole('alertdialog').filter({ hasText: `Delete Deduction ID : ${id}?` });
        await expect(confirm).toBeVisible();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE'
                && new URL(r.url()).pathname.endsWith(`/api/Settlements/DeleteSettlementsDeductionCost/${id}`)),
            confirm.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `Delete deduction ${id} failed`).toBeTruthy();
        await expect(this.row(description)).toHaveCount(0);
    }
}

module.exports = DeductionSection;
