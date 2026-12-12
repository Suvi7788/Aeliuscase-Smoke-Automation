const { expect } = require("@playwright/test");
const { NoteList } = require("../components/NoteList");
const SettlementSection = require("./SettlementSection");

/**
 * Settlements -> Negotiations sub-panel (negotiations list + negotiation notes).
 * A negotiation is added by choosing its type in the panel's "Select Type" dropdown, which opens the
 * "New Negotiation - <type>" sidebar. Negotiations are identified by their unique description (never by position);
 * delete also checks the id shown in the confirmation.
 */
class NegotiationSection {
    constructor(page) {
        this.page = page;
        this.settlement = new SettlementSection(page);
        // Row-level View/Edit/Delete on a negotiation note identified by its unique text
        this.noteList = new NoteList(page);
        this.addNewSettlementNoteBtn = page.locator('button[ptooltip="New Negotiation Note"]');
        this.title = page.locator('span:not(.p-button-label)', { hasText: /^Negotiations \(\d+\)$/ });
        this.panel = page.locator('div').filter({ has: this.title }).filter({ has: page.getByPlaceholder('Search', { exact: true }) }).last();
        this.typeDropdown = this.panel.locator('p-dropdown').filter({ hasText: 'Select Type' });
        this.searchInput = this.panel.getByPlaceholder('Search', { exact: true });
        this.form = page.locator('.p-sidebar').filter({ has: page.locator('textarea[formcontrolname="description"]') })
            .filter({ hasText: /Negotiation - / });
    }

    row(description) {
        return this.page.getByRole('row').filter({ hasText: description });
    }

    async open() {
        await this.settlement.openNegotiations();
        await expect(this.title).toBeVisible();
    }

    async reopen() {
        await this.page.reload();
        await this.settlement.openFromCase();
        await this.open();
    }

    async openAddNewNegotiationNote() {
        await this.addNewSettlementNoteBtn.click();
    }

    async createOwnNegotiation({ type, amount, description }) {
        await expect(async () => {
            if (!await this.form.isVisible()) {
                await this.typeDropdown.click({ timeout: 5000 });
                await this.page.locator('li.p-dropdown-item').filter({ hasText: new RegExp(`^${type}$`) }).first().click({ timeout: 3000 });
            }
            await expect(this.form).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
        await expect(this.form).toContainText(`New Negotiation - ${type}`);
        await this.form.locator('#amountInput').fill(amount);
        await this.form.locator('textarea[formcontrolname="description"]').fill(description);
        const invalid = await this.form.locator('[formcontrolname].ng-invalid').evaluateAll(es => es.map(e => e.getAttribute('formcontrolname')));
        expect(invalid, `Negotiation form has invalid fields: ${invalid.join(', ')}`).toEqual([]);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/Settlements\/AddNewSettlementsNegotiation$/.test(new URL(r.url()).pathname)),
            this.form.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `Negotiation save failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(this.page.locator('.p-toast-message', { hasText: 'Settlement Negotiation was successfully Added' }).first()).toBeVisible();
        await expect(this.form).toBeHidden();
        await expect(this.row(description)).toHaveCount(1);
        return body.data;
    }

    async expectOwnNegotiation({ type, amount, description }) {
        const row = this.row(description);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(type);
        await expect(row).toContainText(SettlementSection.money(amount));
    }

    async viewOwnNegotiation({ type, amount, description }) {
        const menuItem = this.page.getByRole('menuitem', { name: 'View Negotiation', exact: true });
        const viewer = this.page.locator('.p-sidebar').filter({ hasText: `View Negotiation - ${type}` });
        await expect(this.row(description)).toHaveCount(1);
        await expect(async () => {
            if (!await menuItem.isVisible()) await this.row(description).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await menuItem.click({ timeout: 3000 });
            await expect(viewer).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
        await expect(viewer.locator('textarea[formcontrolname="description"]')).toHaveValue(description);
        await expect.poll(async () => Number((await viewer.locator('#amountInput').inputValue()).replace(/[^\d.]/g, ''))).toBe(Number(amount));
        await viewer.getByRole('button', { name: /Close/ }).first().click();
        await expect(viewer).toBeHidden();
    }

    // The list search filters by negotiation type: the own row stays listed and every listed row has that type
    async searchByType(term, { type, description }) {
        await this.searchInput.fill(term);
        await this.searchInput.press('Enter');
        await expect(this.row(description)).toHaveCount(1);
        const rows = this.panel.locator('tbody tr').filter({ has: this.page.locator('button[ptooltip="Options"]') });
        for (const text of await rows.allInnerTexts()) expect(text).toContain(type);
    }

    async clearSearch() {
        await this.searchInput.fill('');
        await this.searchInput.press('Enter');
    }

    async deleteOwnNegotiation(description, id) {
        await expect(this.row(description)).toHaveCount(1);
        await this.row(description).locator('button[ptooltip="Delete Negotiation"]').click();
        const confirm = this.page.getByRole('alertdialog').filter({ hasText: `Delete Negotiation ID : ${id}?` });
        await expect(confirm).toBeVisible();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/Settlements\/DeleteSettlementsNegotiation$/.test(new URL(r.url()).pathname)
                && new URL(r.url()).searchParams.get('id') === String(id)),
            confirm.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `Delete negotiation ${id} failed`).toBeTruthy();
        await expect(this.row(description)).toHaveCount(0);
    }

    async expectNoNegotiation(description) {
        await expect(this.row(description)).toHaveCount(0);
    }
}

module.exports = NegotiationSection;
