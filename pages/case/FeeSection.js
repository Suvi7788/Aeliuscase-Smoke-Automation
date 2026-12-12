const { expect } = require("@playwright/test");
const SettlementSection = require("./SettlementSection");

/**
 * Settlements panel -> Fees table (Attorney, Social Security, Rehabilitation, Deposition, Other).
 * Existing bills on the automation case were entered by another user and are never touched: tests add their own
 * bill under "Other" with a unique amount and comment, and every delete is confirmed against the id returned when the
 * record was saved (the confirmation shows "Delete Payment ID : <id>?"; any other record is cancelled).
 */
class FeeSection {
    constructor(page) {
        this.page = page;
        this.settlement = new SettlementSection(page);
        this.form = page.locator('.p-sidebar').filter({ has: page.locator('textarea[formcontrolname="comment"]') });
        this.comment = this.form.locator('textarea[formcontrolname="comment"]');
    }

    // Unique amount 7.01 .. 7.99 that is not listed yet
    async uniqueAmount() {
        for (let i = 0; i < 20; i++) {
            const amount = `7.${String(1 + Math.floor(Math.random() * 99)).padStart(2, '0')}`;
            if (await this.page.getByRole('row').filter({ hasText: SettlementSection.money(amount) }).count() === 0) return amount;
        }
        throw new Error('no unused fee amount found');
    }

    // The bill's own row (holds its Options button), identified by the unique amount
    billRow(amount) {
        return this.page.getByRole('row').filter({ hasText: SettlementSection.money(amount) })
            .filter({ has: this.page.locator('button[ptooltip="Options"]') });
    }

    // Reload and reopen the panel; keeps the injury's fee records from GET GetAllSettlementsFeesByInjuryId
    async reopen() {
        await this.page.reload();
        const fees = this.page.waitForResponse(r => r.url().includes('/api/Settlements/GetAllSettlementsFeesByInjuryId'));
        await this.settlement.openFromCase();
        this.fees = (await (await fees).json()).data || [];
    }

    async save(method, toast) {
        const invalid = await this.form.locator('[formcontrolname].ng-invalid').evaluateAll(es => es.map(e => e.getAttribute('formcontrolname')));
        expect(invalid, `Fee form has invalid fields: ${invalid.join(', ')}`).toEqual([]);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === method && /\/api\/Settlements\/\w*SettlementsFee\w*$/.test(new URL(r.url()).pathname)),
            this.form.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `Fee save failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(this.page.locator('.p-toast-message', { hasText: toast }).first()).toBeVisible();
        await expect(this.form).toBeHidden();
        return body.data;
    }

    // New "Other" bill by the logged-in automation account
    async createOwnBill(amount, comment) {
        await this.page.getByRole('row', { name: 'Other Add Bill' }).getByRole('button', { name: 'Add Bill' }).click();
        await expect(this.form).toContainText('New Other Fees');
        await this.form.locator('#amountInput').fill(amount);
        await this.comment.fill(comment);
        const bill = await this.save('POST', 'Settlement Fees were successfully Added');
        expect(Number(bill.amount)).toBe(Number(amount));
        await expect(this.billRow(amount)).toHaveCount(1);
        return bill;
    }

    // Options -> item on the own bill row; retried because the table refreshes after changes
    async openMenuItem(amount, item) {
        await expect(this.billRow(amount)).toHaveCount(1);
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) await this.billRow(amount).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await menuItem.click({ timeout: 3000 });
            await expect(this.form).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    async viewOwnBill(amount, comment) {
        await this.openMenuItem(amount, 'View Fee');
        await expect(this.form).toContainText('View Other Fees');
        await expect(this.comment).toHaveValue(comment);
        await expect(this.comment).toBeDisabled();
        await this.form.getByRole('button', { name: /Close/ }).first().click();
        await expect(this.form).toBeHidden();
    }

    async editOwnBillComment(amount, comment, newComment) {
        await this.openMenuItem(amount, 'Edit Fee');
        await expect(this.comment).toHaveValue(comment);
        await this.comment.fill(newComment);
        await this.save('PUT', 'Success');
    }

    async addPaymentToOwnBill(amount, payment) {
        await this.billRow(amount).getByRole('button', { name: 'Add Payment' }).click();
        await expect(this.form).toContainText('Add Other Payment');
        await this.form.locator('input[formcontrolname="payment"]').fill(payment);
        return this.save('POST', 'Success');
    }

    // After reopen(): the payment is stored under the own bill and the table lists bill and payment rows
    async expectPayment(bill, payment) {
        const storedBill = this.fees.find(f => f.id === bill.id);
        expect(storedBill, `bill ${bill.id} not returned for the injury`).toBeTruthy();
        const stored = (storedBill.payments || []).find(p => p.id === payment.id);
        expect(stored, `payment ${payment.id} not listed under bill ${bill.id}`).toBeTruthy();
        expect(stored.parentFeeId, 'payment is not linked to the test-owned bill').toBe(bill.id);
        expect(Number(stored.payment)).toBe(Number(payment.payment));
        await expect(this.page.getByRole('row').filter({ hasText: SettlementSection.money(bill.amount) })
            .filter({ has: this.page.locator('button[ptooltip="Options"]') })).toHaveCount(2);
    }

    // Deletes the fee/payment with this id. Candidate rows hold `text` and a delete button; the confirmation names
    // the record id, so any other record's dialog is cancelled without deleting.
    async deleteOwnFee(id, text) {
        const candidates = this.page.getByRole('row').filter({ hasText: text })
            .filter({ has: this.page.locator('button[ptooltip="Delete Payment"]') });
        const count = await candidates.count();
        for (let i = 0; i < count; i++) {
            await candidates.nth(i).locator('button[ptooltip="Delete Payment"]').click();
            const dialog = this.page.getByRole('alertdialog');
            await expect(dialog).toBeVisible();
            if (!(await dialog.innerText()).includes(`Delete Payment ID : ${id}?`)) {
                await dialog.getByRole('button', { name: /Cancel/ }).click();
                await expect(dialog).toBeHidden();
                continue;
            }
            const [response] = await Promise.all([
                this.page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname.endsWith(`/api/Settlements/DeleteSettlementsFee/${id}`)),
                dialog.getByRole('button', { name: /Proceed/ }).click(),
            ]);
            expect(response.ok() && (await response.json()).succeeded, `Delete fee ${id} failed`).toBeTruthy();
            return;
        }
        throw new Error(`Fee/payment ${id} (${text}) not found`);
    }

    async expectNoBill(amount) {
        await expect(this.billRow(amount)).toHaveCount(0);
    }
}

module.exports = FeeSection;
