const { expect } = require("@playwright/test");
const { Menu } = require("../Menu");
const settlementData = require("../../data/settlementData.json");

/**
 * Case header "Injury Details" -> $ icon of an injury -> Settlements panel.
 * The panel shows the injury's settlement (or an empty, disabled form with the "New Settlement" (+) button) and the
 * sub-panel buttons (Settlement Notes, Negotiations, Cost, Medical Summary, Deduction, ...).
 *
 * A settlement is always identified by the id returned when the test created it; edit/delete first check that the
 * panel shows exactly that settlement (GET /api/Settlements/GetAllSettlementsByCaseId).
 */
class SettlementSection {
    constructor(page) {
        this.page = page;
        this.injuryDetailsBtn = page.getByRole('button', { name: /Injury Details/ }).first();
        this.dollarIcons = page.locator('label.settlement-dollar-icon');
        this.newSettlementBtn = page.locator('button[ptooltip="New Settlement"]');
        this.editBtn = page.getByRole('button', { name: 'Edit', exact: true });
        this.deleteBtn = page.locator('button[ptooltip="Delete Settlement"]');
        this.saveBtn = page.getByRole('button', { name: 'Save', exact: true });
        this.amountInput = page.locator('input[formcontrolname="amount"]');
        this.pdRatingsBtn = page.getByRole('button', { name: /^(Add )?PD Ratings$/ });
        this.negotiationsBtn = page.getByRole('button', { name: /^Negotiations/ });
        this.costsBtn = page.getByRole('button', { name: /^Cost$/ });
        this.deductionBtn = page.getByRole('button', { name: /^Deduction/ });
        this.settlementNotesBtn = page.getByRole('button', { name: 'Settlement Notes' });
        this.medicalSummaryBtn = page.getByRole('button', { name: /Medical Summary \(\d+\)/ });
        this.settlements = [];
    }

    dropdown(formControl) {
        return this.page.locator(`p-dropdown[formcontrolname="${formControl}"]`);
    }

    // Open the automation case, then the Settlements panel of its injury settlementData.injuryAdj.
    // Waits for the case's settlements and keeps them for ownership checks.
    async open(caseNo = settlementData.caseNo) {
        await new Menu(this.page).searchForCase(caseNo);
        await this.openFromCase();
    }

    // Hover menu of the case header button; re-hover until it has rendered the injuries
    async showInjuries() {
        await expect(async () => {
            await this.page.mouse.move(5, 5);
            await this.injuryDetailsBtn.hover();
            await expect(this.dollarIcons.first()).toBeVisible({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
    }

    async openFromCase() {
        await this.showInjuries();
        const index = await this.dollarIcons.evaluateAll((icons, adj) =>
            icons.findIndex(i => (i.closest('div')?.innerText || '').trim().startsWith(adj)), settlementData.injuryAdj);
        expect(index, `injury ${settlementData.injuryAdj} not listed under Injury Details`).toBeGreaterThanOrEqual(0);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.url().includes('/api/Settlements/GetAllSettlementsByCaseId')),
            this.dollarIcons.nth(index).click(),
        ]);
        this.settlements = (await response.json()).data || [];
        // the Injury Details hover menu stays open over the panel until the mouse leaves it
        await this.page.mouse.move(400, 700);
        await expect(this.settlementNotesBtn).toBeVisible();
    }

    // Kept for the note specs: opens the panel of the first injury whether or not it has a settlement
    // (the hover menu re-renders while it opens, detaching the icon: re-hover and retry the click as one step)
    async openSettlementPanel() {
        await expect(async () => {
            await this.showInjuries();
            await this.dollarIcons.first().click({ timeout: 5000 });
        }).toPass({ timeout: 60000 });
        await this.page.mouse.move(400, 700);
        await expect(this.settlementNotesBtn).toBeVisible();
    }

    async pick(formControl, optionText) {
        await this.dropdown(formControl).locator('.p-dropdown-trigger').click();
        await this.page.locator('li.p-dropdown-item').filter({ hasText: optionText }).first().click();
        await expect(this.dropdown(formControl)).toContainText(optionText);
    }

    /**
     * New settlement on the injury (which must have none yet): negotiator = automation account, defense negotiator =
     * the test's own Defense Attorney party. Returns the saved settlement.
     */
    async createOwnSettlement(ownParty, amount = settlementData.amount) {
        await expect(this.newSettlementBtn, 'the injury already has a settlement (not created by this test)').toBeVisible();
        await this.newSettlementBtn.click();
        await this.pick('negotiatorId', settlementData.negotiator);
        await this.pick('defenseNegotiatorId', `(Attorney) Defense Attorney - ${ownParty.company}`);
        await this.pick('typeId', settlementData.type);
        await this.amountInput.fill(amount);
        await this.pick('paymentStatusId', settlementData.paymentStatus);
        const submitted = this.page.locator('p-calendar[formcontrolname="submittedDate"] input');
        await submitted.click();
        await submitted.pressSequentially(SettlementSection.today());
        await submitted.press('Tab');
        await this.expectNoInvalidFields();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/Settlements\/AddNewSettlement$/.test(new URL(r.url()).pathname)),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `AddNewSettlement failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect(body.data.defenseNegotiatorId, 'settlement was not saved with the test-owned defense negotiator').toBe(ownParty.id);
        await expect(this.deleteBtn).toBeVisible();
        return body.data;
    }

    // Persistence: after reopening, the injury's only settlement is the own one, with the expected values
    async expectOwnSettlement(own, ownParty, amount) {
        await this.page.reload();
        await this.openFromCase();
        const onInjury = this.settlements.filter(s => s.injuryId === own.injuryId);
        expect(onInjury.map(s => s.id), 'settlements on the injury').toEqual([own.id]);
        expect(onInjury[0].defenseNegotiatorId).toBe(ownParty.id);
        expect(Number(onInjury[0].amount)).toBe(Number(amount));
        await expect(this.dropdown('negotiatorId')).toContainText(settlementData.negotiator);
        await expect(this.dropdown('defenseNegotiatorId')).toContainText(ownParty.company);
        await expect(this.dropdown('typeId')).toContainText(settlementData.type);
        await expect.poll(async () => Number((await this.amountInput.inputValue()).replace(/[^\d.]/g, ''))).toBe(Number(amount));
    }

    // The panel must show the own settlement (and nothing else) before it is changed
    expectShowsOwn(own) {
        const onInjury = this.settlements.filter(s => s.injuryId === own.injuryId);
        expect(onInjury.map(s => s.id), 'the panel does not show the test-owned settlement').toEqual([own.id]);
    }

    async editOwnSettlement(own, newAmount) {
        this.expectShowsOwn(own);
        await this.editBtn.click();
        await this.amountInput.fill(newAmount);
        await this.expectNoInvalidFields();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => ['PUT', 'POST'].includes(r.request().method()) && /\/api\/Settlements\//.test(r.url())
                && !/AddNewSettlement|Get/.test(r.url())),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `Settlement update failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
    }

    async deleteOwnSettlement(own) {
        this.expectShowsOwn(own);
        await this.deleteBtn.click();
        const confirm = this.page.getByRole('alertdialog').filter({ hasText: `Delete Settlement ID : ${own.id}?` });
        await expect(confirm).toBeVisible();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname.endsWith(`/api/Settlements/DeleteSettlement/${own.id}`)),
            confirm.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `DeleteSettlement ${own.id} failed`).toBeTruthy();
        await expect(this.newSettlementBtn).toBeVisible();
    }

    async expectNoSettlement(own) {
        await this.page.reload();
        await this.openFromCase();
        expect(this.settlements.map(s => s.id)).not.toContain(own.id);
    }

    async expectNoInvalidFields() {
        const invalid = await this.page.locator('[formcontrolname].ng-invalid').evaluateAll(es =>
            es.filter(e => e.offsetParent).map(e => e.getAttribute('formcontrolname')));
        expect(invalid, `Settlement form has invalid fields: ${invalid.join(', ')}`).toEqual([]);
    }

    static today() {
        const t = new Date();
        return `${String(t.getMonth() + 1).padStart(2, '0')}/${String(t.getDate()).padStart(2, '0')}/${t.getFullYear()}`;
    }

    async openPDRatings() {
        await this.pdRatingsBtn.click();
    }

    async openNegotiations() {
        await this.negotiationsBtn.click();
    }

    async openCosts() {
        await this.costsBtn.click();
    }

    async openDeduction() {
        await this.deductionBtn.click();
    }

    async openSettlementNotes() {
        await this.settlementNotesBtn.click();
    }

    // Medical Summary sub-panel: one row per medical provider billed on the injury
    async openMedicalSummary() {
        await this.medicalSummaryBtn.click();
        this.medicalSummaryTitle = this.page.locator('span:not(.p-button-label)', { hasText: /^Medical Summary \(\d+\)$/ });
        await expect(this.medicalSummaryTitle).toBeVisible();
    }

    static money(amount) {
        return `$${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
    }

    // The summary lists the provider with its billed amount; the panel title and the button carry the same count
    async expectMedicalSummaryRow(provider, billed) {
        await expect(this.medicalSummaryTitle).toHaveText(await this.medicalSummaryBtn.innerText());
        const row = this.page.getByRole('row').filter({ hasText: provider });
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(SettlementSection.money(billed));
    }

    // Print opens the "Medical Summary Report" sidebar with the same provider row
    async printMedicalSummary(provider, billed) {
        await this.page.getByRole('button', { name: 'Print', exact: true }).first().click();
        const report = this.page.locator('.p-sidebar').filter({ hasText: 'Medical Summary Report' });
        await expect(report).toBeVisible();
        const row = report.getByRole('row').filter({ hasText: provider });
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(SettlementSection.money(billed));
        await expect(report.getByRole('button', { name: /Print/ }).first()).toBeEnabled();
    }
}
module.exports = SettlementSection;
