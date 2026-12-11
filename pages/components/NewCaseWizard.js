const { expect } = require('@playwright/test');
const caseTypeData = require('../../data/caseTypeData.json');

const apiPath = (response) => new URL(response.url()).pathname;

/**
 * The New Case wizard for the non-WCAB case types (Personal Injury, Civil, Employment Law), driven by a case type
 * profile (config/caseTypeProfiles.js). WCAB keeps its own WcabCaseForm (a different wizard: Applicant/Employer/DOI).
 *
 * Verified wizard behaviour (UAT 2026-12-10):
 * - Step 1 'Case Details': only 'Representing' is required. Next SAVES the case (POST /api/CaseFile): from here on the
 *   case exists even if the wizard is not finished.
 * - Step 2 'Plaintiff Details': first and last name are required; Next saves them (POST /api/CasePlaintiff/AddPlaintiff).
 * - Last step(s), by case type:
 *     PI:         'Accident Intake' (Date/Time of Incident required; Day of Week and Statute date are derived), Next
 *                 saves it (POST /api/CaseAccidentIntake); 'Priors & Wrap-Up' (optional), Save (POST /api/CasePriorAndWrap)
 *     Civil:      'Accident Info' (optional), Save (POST /api/CivilAccidentInfo)
 *     Employment: 'COA' (File Number / Filing Date prefilled), Save (POST /api/CaseCoa)
 * - Save opens the new case (/dashboard/case-overview/<id>).
 * - Escape closes the whole wizard: it is never pressed here (overlays are closed by clicking the step heading).
 */
class NewCaseWizard {
    constructor(page, profile) {
        this.page = page;
        this.profile = profile;
        this.root = page.locator('.p-sidebar').filter({ has: page.getByText('New Case', { exact: true }) });
        this.typeDropdown = this.root.locator('p-dropdown[formcontrolname="caseTypeId"]');
        this.representingDropdown = this.root.locator('p-dropdown[formcontrolname="representTypeId"]');
        this.fileNumber = this.root.locator('input[formcontrolname="fileNumber"]');
        this.nextBtn = this.root.locator('button', { hasText: 'Next' });
        this.saveBtn = this.root.getByRole('button', { name: 'Save', exact: true });
        this.created = null;
    }

    // Waits for the write request a step sends and asserts it succeeded for this wizard's case
    async expectSaved(action, method, pathRegex, what) {
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === method && pathRegex.test(apiPath(r)), { timeout: 30000 }),
            action(),
        ]);
        expect(response.ok(), `${what}: HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json();
        expect(body.succeeded, `${what} failed: ${JSON.stringify(body.errors)}`).toBe(true);
        if (this.created) expect(body.data.caseId, `${what} was saved for another case`).toBe(this.created.id);
        return body.data;
    }

    async expectOpen() {
        await expect(this.root).toBeVisible();
        await expect(this.typeDropdown).toBeVisible();
    }

    // The step headings of the stepper (e.g. 'Case Details', 'Plaintiff Details', 'Accident Intake', ...)
    async expectSteps() {
        for (const step of this.profile.wizardSteps) {
            await expect(this.root.getByText(step, { exact: true }).first(), `wizard step '${step}'`).toBeVisible();
        }
    }

    async selectOption(dropdown, name, index = 0) {
        await dropdown.click();
        await this.page.getByRole('option', { name, exact: true }).nth(index).click();
        await expect(dropdown).toContainText(name);
    }

    // Step 1: type + 'Representing' (required). Next saves the case; returns { id, fileNumber }.
    async fillCaseDetails(representing = caseTypeData.representing) {
        await this.expectOpen();
        await this.selectOption(this.typeDropdown, this.profile.label, this.profile.typeOptionIndex);
        // Next stays disabled until 'Representing' is chosen; the step list appears with it
        await expect(this.nextBtn).toBeDisabled();
        await this.selectOption(this.representingDropdown, representing);
        await this.expectSteps();
        await expect(this.fileNumber).toHaveValue(new RegExp(`^${this.profile.numberPrefix}\\d+$`));
        const fileNumber = await this.fileNumber.inputValue();
        const data = await this.expectSaved(() => this.nextBtn.click(), 'POST', /\/api\/CaseFile\/?$/i, 'case create');
        expect(data.caseTypeId, 'case saved with another case type').toBe(this.profile.typeId);
        expect(data.fileNumber).toBe(fileNumber);
        this.created = { id: data.id, fileNumber };
        return this.created;
    }

    // Step 2: the plaintiff's (unique) name. Next saves it.
    async fillPlaintiff(firstName, lastName) {
        const first = this.root.locator('[formcontrolname="firstName"] input');
        const last = this.root.locator('input[formcontrolname="lastName"]');
        await expect(first).toBeVisible();
        await first.fill(firstName);
        await last.fill(lastName);
        await last.press('Tab');
        const data = await this.expectSaved(() => this.nextBtn.click(), 'POST', /\/api\/CasePlaintiff\/AddPlaintiff$/i, 'plaintiff save');
        expect([data.firstName, data.lastName]).toEqual([firstName, lastName]);
    }

    // Last step(s) of the case type, with the test's unique details text; ends on the new case's dashboard
    async completeCaseTypeSteps(detailsText) {
        const steps = {
            pi: async () => {
                await this.fillAccidentIntake(detailsText);
                await this.expectSaved(() => this.nextBtn.click(), 'POST', /\/api\/CaseAccidentIntake\/?$/i, 'accident intake save');
                await expect(this.root.getByText('Additional Case Information')).toBeVisible();
                await this.expectSaved(() => this.saveBtn.click(), 'POST', /\/api\/CasePriorAndWrap\/?$/i, 'priors & wrap-up save');
            },
            civil: async () => {
                await expect(this.root.getByText('Civil Accident Information')).toBeVisible();
                await this.root.locator('textarea[formcontrolname="accidentDesc"]').fill(detailsText);
                const data = await this.expectSaved(() => this.saveBtn.click(), 'POST', /\/api\/CivilAccidentInfo\/?$/i, 'civil accident info save');
                expect(data.accidentDesc).toBe(detailsText);
            },
            employment: async () => {
                await expect(this.root.getByText('Cause of Action')).toBeVisible();
                await expect(this.root.locator('input[formcontrolname="fileNumber"]')).toHaveValue(this.created.fileNumber);
                await this.root.locator('textarea[formcontrolname="facts"]').fill(detailsText);
                const data = await this.expectSaved(() => this.saveBtn.click(), 'POST', /\/api\/CaseCoa\/?$/i, 'cause of action save');
                expect(data.facts).toBe(detailsText);
            },
        };
        await steps[this.profile.key]();
        await expect(this.page).toHaveURL(new RegExp(`/dashboard/case-overview/${this.created.id}(\\?|$)`), { timeout: 30000 });
    }

    // PI 'Accident Intake': Date and Time of Incident are required; Day of Week and Statute of Limitations Date follow
    async fillAccidentIntake(description) {
        const heading = this.root.getByText('Accident Intake Information');
        await expect(heading).toBeVisible();
        const date = this.root.locator('p-calendar[formcontrolname="dateOfIncident"] input');
        await date.click();
        await date.pressSequentially(caseTypeData.dateOfIncident);
        await heading.click();                               // closes the date picker (Escape would close the wizard)
        await expect(date).toHaveValue(caseTypeData.dateOfIncident);
        await expect(this.root.locator('p-dropdown[formcontrolname="dayOfWeek"]')).not.toContainText('Select Day');
        await expect(this.root.locator('p-calendar[formcontrolname="statuteLimitationsDate"] input')).not.toHaveValue('');
        const time = this.root.locator('p-dropdown[formcontrolname="timeOfIncident"]');
        await time.locator('.p-dropdown-trigger').click();
        await this.page.locator('.p-dropdown-panel li').filter({ hasText: new RegExp(`^${caseTypeData.timeOfIncident}$`) }).click();
        await expect(time).toHaveClass(/ng-valid/);
        await this.root.locator('textarea[formcontrolname="accidentDescription"]').fill(description);
    }

    /** Completes the whole wizard; returns { id, fileNumber } of the created case. */
    async createCase({ firstName, lastName, detailsText }) {
        await this.fillCaseDetails();
        await this.fillPlaintiff(firstName, lastName);
        await this.completeCaseTypeSteps(detailsText);
        return this.created;
    }

    // Persistence: after a reload the case header shows the plaintiff, the case number and the case type
    async verifyCreatedCase(firstName, lastName) {
        await this.page.reload();
        await expect(this.page).toHaveURL(new RegExp(`/case-overview/${this.created.id}`));
        // header: <h4>'<plaintiff> vs <defendant>'</h4> followed by 'Status: Open <case type> | CASE DATE ... | Case Number: <n> |'
        await expect(this.page.locator('h4').filter({ hasText: new RegExp(`${firstName} ${lastName}\\s+vs`, 'i') })).toBeVisible({ timeout: 30000 });
        const info = this.page.locator('div.grid').filter({ has: this.page.locator('label', { hasText: 'Case Number:' }) }).first();
        await expect(info).toContainText(new RegExp(`Case Number:\\s*${this.created.fileNumber}\\b`));
        await expect(info).toContainText(new RegExp(`Status:\\s*Open\\s+${this.profile.label}\\b`, 'i'));
    }
}

module.exports = { NewCaseWizard };
