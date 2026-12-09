const { expect } = require("@playwright/test");
const { PartyForm } = require("../components/PartyForm");

class PartiesSection {
    constructor(page) {
        this.page = page;
        this.addPartyButton = page.locator('button[ptooltip="Add a new party"]');
        this.editPartyButton = page.getByText('Edit', { exact: true });
        this.partyForm = new PartyForm(page);
        this.deletePartyButton = page.locator('button[ptooltip="Click to delete party from this case"]');
        this.deletePartyConfirmButton = page.getByRole('button', { name: 'Proceed' });
        // Applicant card 'Note' button (tooltip 'Click to compose a new note'); the old class chain now hits 'Related Cases'
        this.AddApplicantPartyNoteBtn = page.locator('div')
            .filter({ has: page.getByText('Applicant', { exact: true }) })
            .filter({ has: page.getByRole('button', { name: 'Note', exact: true }) })
            .last()
            .getByRole('button', { name: 'Note', exact: true });
    }

    async openPartyForm() {
        await this.addPartyButton.click();
    }

    // ---- Test-owned parties ------------------------------------------------------------------------------------
    // A case may hold several parties of one type, some added by real users (e.g. 'Insurance Carrier (P)').
    // The party card does not show any unique value, so ownership is proven by the unique comment the test
    // saved on the party, read from the party's view panel, before anything is changed or deleted.

    // Panel headers titled with the party type, optionally marked primary/secondary: 'Insurance Carrier (P)' / '(S)'.
    // A case without a carrier shows an empty 'Insurance Carrier (P)' placeholder card, so card counts are not used.
    partyHeaders(partyType) {
        const escaped = partyType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return this.page.locator('.p-panel-header')
            .filter({ has: this.page.locator('span.cursor-pointer', { hasText: new RegExp(`^\\s*${escaped}(\\s*\\([PS]\\))?\\s*$`) }) });
    }

    // Parties tab content has loaded (every case has an Applicant)
    async waitForParties() {
        await expect(this.page.locator('.p-panel-header', { hasText: 'Applicant' }).first()).toBeVisible();
    }

    // The party's view/edit panel (a sidebar inside the Parties tab; the bill sidebar is attached elsewhere)
    get sidePanel() {
        return this.page.getByRole('tabpanel', { name: /Parties/ }).getByRole('complementary');
    }

    get sidePanelComment() {
        return this.sidePanel.locator('textarea[formcontrolname="comments"]');
    }

    // Creates a party of the given type, tagged with the unique comment; asserts the API save and the new card
    async createOwnParty(partyType, companyName, comment) {
        this.partyType = partyType;
        await this.waitForParties();
        await this.openPartyForm();
        await this.selectPartyType(partyType);
        await this.partyForm.fillPartyForm(companyName, false);
        await this.partyForm.updatePartyForm(comment);
        const saved = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseParties$/i.test(new URL(r.url()).pathname));
        await this.partyForm.savePartyForm();
        const response = await saved;
        expect(response.ok(), `party create: HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json();
        expect(body.succeeded, 'party create: succeeded').toBeTruthy();
        await this.verifyPartyCreation();
        // the new card is listed and carries the test's comment
        await this.openOwnParty(partyType, comment);
        await this.closeSidePanel();
        return body.data;
    }

    // Opens the view panel of the party of this type whose comment is exactly `comment`; returns its card index.
    // Fails (without touching anything) when no such party exists.
    async openOwnParty(partyType, comment, { retry = true } = {}) {
        this.partyType = partyType;
        await this.waitForParties();
        if (!retry) return this.scanForOwnParty(partyType, comment);
        // the card list refreshes asynchronously after a save: scan again until the party is listed
        let index;
        await expect(async () => { index = await this.scanForOwnParty(partyType, comment); }).toPass({ timeout: 30000 });
        return index;
    }

    // One pass over the cards of this type (newest last), opening each until the comment matches
    async scanForOwnParty(partyType, comment) {
        const headers = this.partyHeaders(partyType);
        const count = await headers.count();
        for (let i = count - 1; i >= 0; i--) {
            await headers.nth(i).locator('span.cursor-pointer').click();
            await expect(this.sidePanelComment).toBeVisible();
            // the panel's values load asynchronously: give each card a few seconds to show the test's comment
            const own = await expect(this.sidePanelComment).toHaveValue(comment, { timeout: 5000 }).then(() => true, () => false);
            if (own) return i;
            await this.closeSidePanel();
        }
        throw new Error(`No '${partyType}' party with the test's comment '${comment}' on this case (${count} checked)`);
    }

    // The side panel's Close button lies over the case header's 'Injury Details' button: once the panel has closed,
    // that button's overlay (and a party card's phone popover) can open and cover the party cards. Close any
    // open overlay with Escape (no side panel is open then) before the next click on a card.
    async dismissOverlays() {
        const overlays = this.page.locator('.p-overlaypanel').filter({ visible: true });
        await expect(async () => {
            if (await overlays.count()) await this.page.keyboard.press('Escape');
            await expect(overlays).toHaveCount(0, { timeout: 1000 });
        }).toPass({ timeout: 15000 });
    }

    // Success toasts (already asserted by then) sit over the panel's Close button and stay while hovered: close them
    async dismissToasts() {
        const closeIcons = this.page.locator('.p-toast-icon-close').filter({ visible: true });
        await expect(async () => {
            if (await closeIcons.count()) await closeIcons.first().click({ timeout: 2000 });
            await expect(closeIcons).toHaveCount(0, { timeout: 1000 });
        }).toPass({ timeout: 15000 });
    }

    // Opens the Applicant's view panel (the automation case's own applicant)
    async openApplicant() {
        await this.waitForParties();
        await this.partyHeaders('Applicant').locator('span.cursor-pointer').click();
        await expect(this.sidePanel).toBeVisible();
    }

    async closeSidePanel() {
        await this.dismissToasts();
        await this.dismissOverlays();                       // e.g. a bill's Options popover left open
        if (await this.sidePanel.isVisible()) await this.sidePanel.locator('button[label="Close"]').click();
        await expect(this.sidePanel).toBeHidden();
        await this.dismissOverlays();
    }

    // Deletes only the party proven to be the test's own (see openOwnParty); asserts the API delete and the toast.
    // (The Delete tests also reload and check the party is gone.)
    async deleteOwnParty(partyType, comment) {
        const index = await this.openOwnParty(partyType, comment);
        await this.closeSidePanel();
        const headers = this.partyHeaders(partyType);
        await headers.nth(index).locator('button[ptooltip="Click to delete party from this case"]').click();
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/CaseParties/i.test(new URL(r.url()).pathname));
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok(), `party delete: HTTP ${response.status()}`).toBeTruthy();
        await this.verifyRecordDeletion();
    }

    // Persisted comment, read back after a reload of the Parties tab
    async expectOwnPartyPersisted(partyType, comment, caseTabs) {
        await this.page.reload();
        await caseTabs.open('parties');
        await this.openOwnParty(partyType, comment);
        await expect(this.sidePanelComment).toHaveValue(comment);
        await this.closeSidePanel();
    }

    async selectPartyType(partyType) {
        this.partyType = partyType;
        await this.page.getByRole('complementary').getByText(partyType, { exact: true }).click();
    }

    async verifyPartyCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${this.partyType} party was successfully added` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }
    async verifyRecordCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `Record successfully created` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }
    async verifyPartyUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${this.partyType} party was successfully update` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }

    async verifyEmployerApplicantUpdate(party) {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${party} successfully update` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }
    async openCreatedParty(partyType) {
        this.partyType = partyType;
        await this.page.getByText(partyType).first().click();
    }
    async navigateToEditParty() {
        await this.editPartyButton.click();
    }


    // async deleteParty() {
    //     await this.deletePartyButton.click();
    //     await this.deletePartyConfirmButton.click();
    // }
    async deleteParty(partyName) {
        const partyHeader = this.page
            .locator('.p-panel-header')
            .filter({ hasText: partyName });

        // await expect(partyHeader).toHaveCount(1);

        await partyHeader
            .locator('button[ptooltip="Click to delete party from this case"]').first()
            .click();

        await this.deletePartyConfirmButton.click();
    }



    async verifyRecordDeletion() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Party successfully Deleted' })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }

    async verifyPriorTreatmentDeletion() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'successfully deleted' })).toBeVisible();
    }

    async openPartyNoteForm() {
        await this.AddApplicantPartyNoteBtn.click();
    }

    //Verify Task Creation
    async verifyNoteCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async verifyMedicalBillAdded() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Medical Bill added successfully' })).toBeVisible();
    }

    async verifyMedicalBillUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Medical Bill updated successfully' })).toBeVisible();
    }

    async verifyMedicalBillDeletion() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Medical Bill Deleted successfully!' })).toBeVisible();
    }
}

module.exports = { PartiesSection };
