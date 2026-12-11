const { expect } = require('@playwright/test');
const SettlementSection = require('./SettlementSection');
const { Menu } = require('../Menu');

/**
 * Settlement of a Personal Injury / Civil / Employment Law case (verified in UAT, 2026-12-11: same screen on all three).
 * Opened like WCAB's (hover the case header button -> $ icon), but per CASE, not per injury: the hover menu of the
 * type's details button (profile.detailsButton) lists the case once, with one $ icon. The panel is 'Settlement Details'
 * (three legal fees, comments, refund, referral source; no negotiator / type / amount fields as on WCAB); the case has
 * at most one settlement: the '+' (Add new settlement) button shows while it has none.
 *
 * Reused from SettlementSection: the sub-panel buttons, the ownership check (the case's settlements are exactly the
 * test's own) and the delete (confirmation 'Delete Settlement ID : <id>?' -> DELETE /api/Settlements/DeleteSettlement/<id>).
 */
class CaseTypeSettlementSection extends SettlementSection {
    constructor(page, profile) {
        super(page);
        this.profile = profile;
        this.injuryDetailsBtn = page.getByRole('button', { name: new RegExp(`^${profile.detailsButton}`) }).first();
        this.newSettlementBtn = page.locator('button[ptooltip="Add new settlement"]');
        this.deleteBtn = page.locator('button[ptooltip="Delete settlement"]');
        this.closeBtn = page.getByRole('button', { name: 'Close', exact: true });
        this.feeDescription = page.locator('input[formcontrolname="legalFee1Description"]');
        this.feeGross = page.locator('input[formcontrolname="legalFee1Gross"]');
        this.feePct = page.locator('input[formcontrolname="legalFee1FeePct"]');
        this.comments = page.locator('textarea[formcontrolname="comments"]');
        this.maxLengthError = page.getByText('Maximum length cannot exceed 20 characters');
    }

    async open(caseNo = this.profile.caseNo) {
        await new Menu(this.page).searchForCase(caseNo);
        await this.openFromCase();
    }

    // The type's header hover menu lists only this case: one $ icon
    async openFromCase() {
        await this.showInjuries();
        await expect(this.dollarIcons.filter({ visible: true })).toHaveCount(1);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.url().includes('/api/Settlements/GetAllSettlementsByCaseId')),
            this.dollarIcons.filter({ visible: true }).click(),
        ]);
        this.settlements = (await response.json()).data || [];
        await this.page.mouse.move(400, 700);              // the hover menu stays open over the panel until the mouse leaves
        await expect(this.settlementNotesBtn).toBeVisible();
    }

    // The case's settlements are exactly the test's own one (a case has one settlement; no injury on these types)
    expectShowsOwn(own) {
        expect(this.settlements.map(s => s.id), 'the panel does not show the test-owned settlement').toEqual([own.id]);
    }

    async startNew() {
        await expect(this.newSettlementBtn, 'the case already has a settlement (not created by this test)').toBeVisible();
        expect(this.settlements, 'the case already has a settlement (not created by this test)').toEqual([]);
        await this.newSettlementBtn.click();
        await expect(this.saveBtn).toBeVisible();
        await expect(this.feeDescription).toBeEditable();
    }

    // Validation: a legal fee description longer than 20 characters is flagged and nothing is saved
    async expectFeeDescriptionMaxLength(tooLong) {
        let posted = false;
        const watch = r => { if (r.method() === 'POST' && /\/api\/Settlements\/AddNewSettlement$/.test(new URL(r.url()).pathname)) posted = true; };
        this.page.on('request', watch);
        try {
            await this.feeDescription.fill(tooLong);
            await this.feeDescription.blur();
            await expect(this.maxLengthError).toBeVisible();
            await expect(this.feeDescription).toHaveClass(/ng-invalid/);
            await this.saveBtn.click();
            // the form stays open in edit mode, with the error
            await expect(this.saveBtn).toBeVisible();
            await expect(this.maxLengthError).toBeVisible();
            await expect(this.deleteBtn).toBeHidden();
        } finally {
            this.page.off('request', watch);
        }
        expect(posted, 'a settlement was saved with an invalid fee description').toBe(false);
    }

    /**
     * Saves the new settlement with legal fee 1 (description <= 20 chars, gross, fee %) and the unique comment.
     * Returns the saved settlement (its id identifies it from now on).
     */
    async createOwnSettlement({ description, gross, pct, comment }) {
        await this.feeDescription.fill(description);
        await this.feeGross.fill(String(gross));
        await this.feePct.fill(String(pct));
        await this.comments.fill(comment);
        await this.expectNoInvalidFields();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/Settlements\/AddNewSettlement$/.test(new URL(r.url()).pathname)),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `AddNewSettlement failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        const sent = response.request().postDataJSON();
        expect(sent.piComments, 'the settlement was not sent with the test comment').toBe(comment);
        await expect(this.deleteBtn).toBeVisible();
        return body.data;
    }

    // Persistence: after a reload the case's only settlement is the own one, with the saved values
    async expectOwnSettlement(own, { description, gross, pct, comment }) {
        await this.page.reload();
        await this.openFromCase();
        this.expectShowsOwn(own);
        const saved = this.settlements[0];
        expect(saved.piLegalFee1Description).toBe(description);
        expect(Number(saved.piLegalFee1Gross)).toBe(Number(gross));
        expect(Number(saved.piLegalFee1FeePct)).toBe(Number(pct));
        expect(Number(saved.piLegalFee1LegalFee)).toBe(Number(gross) * Number(pct) / 100);
        expect(saved.piComments).toBe(comment);
        await expect(this.feeDescription).toHaveValue(description);
        await expect(this.comments).toHaveValue(comment);
        await expect(this.deleteBtn).toBeVisible();
    }

    // Edit -> new comment -> Save; asserts the update was sent for the own settlement
    async updateOwnComment(own, comment) {
        this.expectShowsOwn(own);
        await this.editBtn.click();
        await expect(this.comments).toBeEditable();
        await this.comments.fill(comment);
        await this.expectNoInvalidFields();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => ['PUT', 'POST'].includes(r.request().method()) && /\/api\/Settlements\//.test(r.url())
                && !/AddNewSettlement|Get/.test(r.url())),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `Settlement update failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect(response.request().postDataJSON().id, 'the update was not sent for the test-owned settlement').toBe(own.id);
        await expect(this.deleteBtn).toBeVisible();
    }

    async expectComment(own, comment) {
        await this.page.reload();
        await this.openFromCase();
        this.expectShowsOwn(own);
        expect(this.settlements[0].piComments).toBe(comment);
        await expect(this.comments).toHaveValue(comment);
    }

    async expectNoSettlement(own) {
        await this.page.reload();
        await this.openFromCase();
        expect(this.settlements.map(s => s.id)).not.toContain(own.id);
        await expect(this.newSettlementBtn).toBeVisible();
    }
}

module.exports = CaseTypeSettlementSection;
