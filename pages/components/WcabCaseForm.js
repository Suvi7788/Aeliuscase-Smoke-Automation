const { expect } = require("@playwright/test");

class WcabCaseForm {
    constructor(page) {
        this.page = page;
        this.caseTypeDropdown = page.locator('span[role="combobox"][aria-label="Select from List"]');
        this.caseTypeOption = page.getByRole('option', { name: 'WCAB', exact: true });
        this.nextBtn = page.locator('button', { hasText: 'Next' });
        this.applicationSection = page.locator('app-applicant-details').getByText('Applicant Details');
        this.applicantSalutation = page.locator('span[role="combobox"].p-dropdown-label-empty');
        this.applicantFirstName = page.locator('input[placeholder="First Name"]');
        this.applicantLastName = page.locator('input[placeholder="Last Name"]');
        this.applicantSalutationOption = page.getByRole('option', { name: 'Mr', exact: true });
        this.companyName = page.locator('p-autocomplete[formcontrolname="company"] input[role="combobox"]');
        this.DOI = page.locator('input[formcontrolname="doiStart"]');
        this.submitBtn = page.getByRole('button', { name: 'Submit' });

    }
    async createCase(firstName, lastName, companyName) {
        await this.caseTypeDropdown.click();
        await this.caseTypeOption.waitFor();
        await this.caseTypeOption.click();
        await this.nextBtn.click();
        await this.applicationSection.waitFor();
        await this.applicantFirstName.fill(firstName);
        await this.applicantLastName.fill(lastName);
        await this.applicantSalutation.click();
        await this.applicantSalutationOption.click();
        await this.nextBtn.click();
        await this.companyName.fill(companyName);
        await this.nextBtn.click();
        await this.DOI.fill('2025-12-01');
        // the app opens the created case
        await this.submitBtn.click();
        await expect(this.page).toHaveURL(/\/dashboard\/case-overview\/\d+/, { timeout: 30000 });
        this.createdCaseId = Number(this.page.url().match(/case-overview\/(\d+)/)[1]);
        return this.createdCaseId;
    }

    async verifyCaseCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully created the case' })).toBeVisible();
    }

    // Persistence: after a reload the created case still shows the (unique) applicant in its header
    async verifyCreatedCase(firstName, lastName) {
        await this.page.reload();
        await expect(this.page).toHaveURL(new RegExp(`/case-overview/${this.createdCaseId}`));
        await expect(this.page.getByText(new RegExp(`${firstName} ${lastName}\\s+vs`, 'i')).first()).toBeVisible();
    }
}
module.exports = { WcabCaseForm };