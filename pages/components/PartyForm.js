const { expect } = require('@playwright/test');

class PartyForm {
    constructor(page) {
        this.page = page;
        this.companyNameInput = page.locator('p-autocomplete[formcontrolname="company"] input');
        this.companyNameInputRolodex = page.locator('button[placeholder="company"]');
        this.companyInput = page.locator('[formcontrolname="company"] input');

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
    /**
     * New party form: types the test's own automation company (no suggestion is picked: suggestions are other cases'
     * parties, i.e. real business companies), the unique comment and, for a Medical Provider, the unique doctor.
     * Clicking into the comment closes the suggestion list (Escape would close the whole panel).
     */
    // partyOption: 'Party Options' (Plaintiff / Defendant) is required on Personal Injury, Civil and Employment Law
    // cases (WCAB has no such field)
    async fillOwnParty({ company, comment, doctor, partyOption }) {
        const form = this.page.getByRole('complementary').filter({ hasText: 'Add New Party' });
        await form.locator('[formcontrolname="company"] input').fill(company);
        await form.locator('textarea[formcontrolname="comments"]').click();
        await form.locator('textarea[formcontrolname="comments"]').fill(comment);
        if (doctor) {
            await expect(form.locator('input[formcontrolname="imrDoctor"]'), 'this party type has no Doctor field').toBeVisible({ timeout: 5000 });
            await form.locator('input[formcontrolname="imrDoctor"]').fill(doctor);
        }
        if (partyOption) {
            const option = form.locator('p-dropdown[formcontrolname="partyOptionId"]');
            await option.click();
            await this.page.getByRole('option', { name: partyOption, exact: true }).click();
            await expect(option).toContainText(partyOption);
        }
        await expect(form.locator('[formcontrolname="company"] input')).toHaveValue(company);
    }

    // Company (typed automation name; the suggestions are other cases' real companies), the unique doctor name and one
    // 'Record Requested' type (required: Save does nothing otherwise). Clicking the doctor field closes the suggestions.
    async fillPriorTreatmentForm(companyName, doctorName) {
        const company = this.priorTreatmentDialog.locator('[formcontrolname="company"] input');
        await company.fill(companyName);
        await this.priorTreatmentDoctorInput.click();
        await expect(company).toHaveValue(companyName);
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
        return { sent: response.request().postDataJSON(), body: await response.json().catch(() => ({})) };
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

    // Sets the billed amount of the open bill form to an explicit value
    async setMedicalBillAmount(amount) {
        await this.billed.fill(String(amount));
        await expect(this.billed).toHaveValue(new RegExp(String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ',?')));
    }

    // The billed amount of the party's only bill, read from its edit form (closed again without saving)
    async medicalBillAmount() {
        await this.navigateToEditMedicalBill();
        const value = Number((await this.billed.inputValue()).replace(/[^\d.]/g, ''));
        await this.page.locator('app-medical-billing-crud').getByRole('button', { name: /Close|Cancel/ }).first().click();
        await expect(this.saveMedicalBillingBtn).toBeHidden();
        return value;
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