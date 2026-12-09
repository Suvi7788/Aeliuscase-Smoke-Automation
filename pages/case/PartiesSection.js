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
