const { expect } = require('@playwright/test');

class PartyForm {
    constructor(page) {
        this.page = page;
        this.companyNameInput = page.locator('p-autocomplete[formcontrolname="company"] input');
        this.companyNameInputRolodex = page.locator('button[placeholder="company"]');
        this.companyInput = page.locator('[formcontrolname="company"] input');

        this.companyNameOption = page.getByRole('option', { name: /Med/i }).first();
        this.saveButton = page.getByRole('button', { name: 'Save' });
        // Prior treatment providers: a table in the Applicant's view panel; each provider opens in its own dialog
        const applicantPanel = page.getByRole('tabpanel', { name: /Parties/ }).getByRole('complementary');
        this.addPriorTreatmentProvidersBtn = applicantPanel.locator('button[ptooltip="Add a new prior treatment providers"]');
        this.priorTreatmentRows = applicantPanel.locator('table')
            .filter({ has: page.getByRole('columnheader', { name: 'Prior Medical Provider' }) }).locator('tbody tr');
        this.priorTreatmentDialog = page.getByRole('dialog').filter({ hasText: 'Prior Treatment Provider' });
        this.priorTreatmentDoctorInput = this.priorTreatmentDialog.locator('input[formcontrolname="doctor"]');
        this.priorTreatmentComments = this.priorTreatmentDialog.locator('textarea[formcontrolname="comments"]');
        this.commentInput = page.locator('textarea[formcontrolname="comments"]');
        this.applicantAddress = page.getByRole('textbox', { name: 'Street' });
        this.editPartyButton = page.locator('button[ptooltip="Edit"]').first();
        this.editPartyButton = page.getByText('Edit', { exact: true });
        this.applicantFirstName = page.locator('input[placeholder="First Name"]');
        this.applicantLastName = page.locator('input[placeholder="Last Name"]');
        this.addMedicalBillingBtn = page.locator('button[ptooltip="New Medical Billing"]').first();
        this.selectedDOIs = page.locator('p-multiselect[formcontrolname="selectedDOIs"]');
        this.selectAllDOIs = page.locator('.p-checkbox-box[aria-label="All items unselected"]');
        this.billed = page.locator('input[formcontrolname="billed"]');
        this.saveMedicalBillingBtn = page.locator('app-medical-billing-crud').getByRole('button', { name: 'Save' });
        this.optionsBtn = page.locator('button[ptooltip="Options"]').first();
        this.editMedicalBillBtn = page.getByText('Edit Medical Bill');
        this.deleteBillBtn = page.locator('button[ptooltip="Delete Bill"]').first();
        this.deleteBillConfirmButton = page.getByRole('button', { name: 'Proceed' });

    }
    async fillPartyForm(companyName, isFromRolodex) {

        await this.companyInput.fill(companyName);

        if (!isFromRolodex) {
            await this.companyNameOption.click();
            this.page.isFromRolodex = isFromRolodex;
        }
    }

    // Company (autocomplete), the unique doctor name and one 'Record Requested' type (required: Save does nothing otherwise)
    async fillPriorTreatmentForm(companyName, doctorName) {
        await this.priorTreatmentDialog.locator('[formcontrolname="company"] input').fill(companyName);
        await this.companyNameOption.click();
        await this.priorTreatmentDoctorInput.fill(doctorName);
        await this.priorTreatmentDialog.locator('p-checkbox[formcontrolname="IsMedical"] .p-checkbox-box').click();
        await expect(this.priorTreatmentDialog.locator('p-checkbox[formcontrolname="IsMedical"] input')).toBeChecked();
    }

    async savePartyForm() {
        await this.saveButton.click();
    }

    // Saves the open dialog (add: POST, edit: PUT); asserts the API save and that the dialog closed
    async savePriorTreatmentForm() {
        const saved = this.page.waitForResponse(r => ['POST', 'PUT'].includes(r.request().method())
            && /PriorTreatment/i.test(new URL(r.url()).pathname));
        await this.priorTreatmentDialog.getByRole('button', { name: 'Save' }).click();
        const response = await saved;
        expect(response.ok(), `prior treatment save: HTTP ${response.status()}`).toBeTruthy();
        await expect(this.priorTreatmentDialog).toBeHidden();
    }

    async updatePartyForm(comment) {
        await this.commentInput.fill(comment);
    }
    async updateApplicantAddress(street) {
        await this.applicantAddress.fill(street);
    }
    async openAddPriorTreatmentProviderForm() {
        await this.addPriorTreatmentProvidersBtn.click();
        await expect(this.priorTreatmentDialog).toBeVisible();
    }

    // ---- Test-owned prior treatment providers: the table shows no unique value, so each row's dialog is opened
    // and the provider is the test's own only when its doctor is the test's unique doctor name.

    // Opens (read-only) the dialog of the provider with this doctor; returns its row index. Retries while the table refreshes.
    async openOwnPriorTreatment(doctorName, { retry = true } = {}) {
        let index;
        const scan = async () => {
            const count = await this.priorTreatmentRows.count();
            for (let i = 0; i < count; i++) {
                await this.priorTreatmentRows.nth(i).locator('button[ptooltip="Edit"]').click();
                await expect(this.priorTreatmentDialog).toBeVisible();
                const own = await expect(this.priorTreatmentDoctorInput).toHaveValue(doctorName, { timeout: 3000 }).then(() => true, () => false);
                if (own) { index = i; return; }
                await this.closePriorTreatmentDialog();
            }
            throw new Error(`No prior treatment provider with the test's doctor '${doctorName}' (${count} checked)`);
        };
        if (retry) await expect(scan).toPass({ timeout: 30000 }); else await scan();
        return index;
    }

    async closePriorTreatmentDialog() {
        await this.priorTreatmentDialog.getByRole('button', { name: 'Close' }).click();
        await expect(this.priorTreatmentDialog).toBeHidden();
    }

    // Edits the comment of the test's own provider and saves it
    async updateOwnPriorTreatmentComment(doctorName, comment) {
        await this.openOwnPriorTreatment(doctorName);
        await this.priorTreatmentDialog.getByRole('button', { name: 'Edit' }).click();
        await this.priorTreatmentComments.fill(comment);
        await this.savePriorTreatmentForm();
    }

    async expectOwnPriorTreatmentComment(doctorName, comment) {
        await this.openOwnPriorTreatment(doctorName);
        await expect(this.priorTreatmentComments).toHaveValue(comment);
        await this.closePriorTreatmentDialog();
    }

    // Deletes only the provider proven to be the test's own; asserts the API delete
    async deleteOwnPriorTreatment(doctorName) {
        const index = await this.openOwnPriorTreatment(doctorName);
        await this.closePriorTreatmentDialog();
        await this.priorTreatmentRows.nth(index).locator('button[ptooltip="Delete"]').click();
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /priortreatment/i.test(new URL(r.url()).pathname));
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok(), `prior treatment delete: HTTP ${response.status()}`).toBeTruthy();
    }




    async navigateToEditParty() {
        await this.editPartyButton.click();
    }

    async fillRolodexPeopleForm(firstName, lastName) {
        await this.applicantFirstName.fill(firstName);
        await this.applicantLastName.fill(lastName);
    }

    async addMedicalBilling() {
        await this.addMedicalBillingBtn.click();
    }

    async fillMedicalBillingForm(billValue) {
        await this.selectedDOIs.click();
        await this.selectAllDOIs.click();
        await this.billed.fill(billValue);
    }

    // Saves the bill: asserts the API save succeeded and waits until the billing sidebar has closed
    // (while it animates out it intercepts clicks on the party panel)
    async saveMedicalBillingForm() {
        const saved = this.page.waitForResponse(r => ['POST', 'PUT'].includes(r.request().method())
            && /bill/i.test(new URL(r.url()).pathname));
        await this.saveMedicalBillingBtn.click();
        const response = await saved;
        expect(response.ok(), `medical bill save: HTTP ${response.status()}`).toBeTruthy();
        await expect(this.saveMedicalBillingBtn).toBeHidden();
    }

    // Number of bills listed on the open party (refreshed from the server after each change)
    async expectMedicalBillCount(count) {
        await expect(this.page.getByText(`Medical Billing (${count})`)).toBeVisible();
    }

    async navigateToEditMedicalBill() {
        await expect(async () => {
            await this.optionsBtn.click();
            await this.editMedicalBillBtn.click({ timeout: 2000 });
        }).toPass({ timeout: 30000 });
        await expect(this.saveMedicalBillingBtn).toBeVisible();
    }

    async updateMedicalBillForm() {
        await this.billed.click();
        await this.page.keyboard.press('ArrowUp');
    }

    async deleteMedicalBill() {
        await this.deleteBillBtn.click();
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /bill/i.test(new URL(r.url()).pathname));
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok(), `medical bill delete: HTTP ${response.status()}`).toBeTruthy();
    }


}
module.exports = { PartyForm };