const { expect } = require('@playwright/test');
const caseTypeData = require('../../data/caseTypeData.json');

const apiPath = (response) => new URL(response.url()).pathname;

// The case-type tab of each non-WCAB case type (WCAB: 'Injury', see CaseInjurySection), verified in UAT 2026-12-10:
//   PI 'Accident':  the Accident Intake form: editable (Save / Cancel) while the case has no intake, afterwards
//                   read-only until Edit; Date and Time of Incident are required
//   Civil 'Civil':  'Civil Accident Information', read-only until Edit (Save / Close)
//   Employment 'COA': 'Cause of Action', read-only until Edit (Save / Close); in edit mode 'Add COA entry' opens a side
//                   panel whose Save stores the entry at once (POST /api/CaseCoaEntry); rows have Edit / Delete
const TABS = {
    pi: { label: 'Accident', heading: /^Accident Intake Information/, field: 'accidentDescription', api: /\/api\/CaseAccidentIntake(\/\d+)?\/?$/i },
    civil: { label: 'Civil', heading: /^Civil Accident Information$/, field: 'accidentDesc', api: /\/api\/CivilAccidentInfo(\/\d+)?\/?$/i },
    employment: { label: 'COA', heading: /^Cause of Action$/, field: 'facts', api: /\/api\/CaseCoa(\/\d+)?\/?$/i },
};

class CaseTypeDetailsTab {
    constructor(page, profile) {
        this.page = page;
        this.profile = profile;
        this.tab = TABS[profile.key];
        this.panel = page.getByRole('tabpanel', { name: new RegExp(this.tab.label) });
        this.heading = this.panel.getByText(this.tab.heading);   // PI: 'Accident Intake Information (<injury type>)'
        this.detailsField = this.panel.locator(`textarea[formcontrolname="${this.tab.field}"]`);
        this.editBtn = this.panel.getByRole('button', { name: 'Edit', exact: true });
        this.saveBtn = this.panel.getByRole('button', { name: 'Save', exact: true });
        this.coaRows = this.panel.locator('table').last().locator('tbody tr');
    }

    async open(caseTabs) {
        await caseTabs.open(this.profile.specificTab);
        await expect(this.heading).toBeVisible({ timeout: 30000 });
    }

    // Reload the case and come back to this tab (persistence checks read what the server returns)
    async reopen(caseTabs) {
        await this.page.reload();
        await this.open(caseTabs);
    }

    // Read mode shows 'Edit', edit mode 'Save' (a PI case without an intake opens in edit mode; COA stays in edit
    // mode after adding an entry)
    async startEditing() {
        await expect(this.editBtn.or(this.saveBtn).first()).toBeVisible();
        if (await this.editBtn.isVisible()) await this.editBtn.click();
        await expect(this.saveBtn).toBeVisible();
        await expect(this.detailsField).toBeEditable();
    }

    // Saves the tab's form (POST or PUT of the case type's details API) and asserts the saved details text
    async save(expectedText) {
        const [response] = await Promise.all([
            this.page.waitForResponse(r => ['POST', 'PUT'].includes(r.request().method()) && this.tab.api.test(apiPath(r)), { timeout: 30000 }),
            this.saveBtn.click(),
        ]);
        expect(response.ok(), `${this.tab.label} save: HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json();
        expect(body.succeeded, `${this.tab.label} save failed: ${JSON.stringify(body.errors)}`).toBe(true);
        expect(body.data[this.tab.field], 'saved details text').toBe(expectedText);
        const caseId = Number((this.page.url().match(/case-overview\/(\d+)/) || [])[1]);
        expect(body.data.caseId, `${this.tab.label} details were saved for another case`).toBe(caseId);
    }

    // PI: an intake saved without Date/Time of Incident cannot be saved again: fill them when the case has none yet
    async ensureAccidentIntakeRequiredFields() {
        const date = this.panel.locator('p-calendar[formcontrolname="dateOfIncident"] input');
        if (!(await date.inputValue())) {
            await date.click();
            await date.pressSequentially(caseTypeData.dateOfIncident);
            await this.heading.click();
            await expect(date).toHaveValue(caseTypeData.dateOfIncident);
        }
        const time = this.panel.locator('p-dropdown[formcontrolname="timeOfIncident"]');
        if (await time.evaluate(e => e.classList.contains('ng-invalid'))) {
            await time.locator('.p-dropdown-trigger').click();
            await this.page.locator('.p-dropdown-panel li').filter({ hasText: new RegExp(`^${caseTypeData.timeOfIncident}$`) }).click();
        }
        await expect(this.panel.locator('[formcontrolname].ng-invalid')).toHaveCount(0);
    }

    /** Replaces the case type's details text (PI accident description, Civil accident description, COA facts). */
    async updateDetailsText(text) {
        await this.startEditing();
        if (this.profile.key === 'pi') await this.ensureAccidentIntakeRequiredFields();
        await this.detailsField.fill(text);
        await this.save(text);
    }

    async expectDetailsText(text) {
        await expect(this.detailsField).toHaveValue(text);
    }

    // ---- Employment Law: COA entries ----------------------------------------------------------------------------

    coaRow(explain) {
        return this.coaRows.filter({ hasText: explain });
    }

    /** Adds a COA entry carrying the test's unique disposition explanation; returns its id. */
    async addOwnCoaEntry(explain) {
        await this.startEditing();
        await this.panel.locator('button[ptooltip="Add COA entry"], button[aria-label="Add COA entry"]').first().click();
        const side = this.page.getByRole('complementary').filter({ hasText: 'Add COA Entry' });
        await expect(side).toBeVisible();
        await side.locator('p-dropdown[formcontrolname="coaType"]').click();
        await this.page.locator('.p-dropdown-panel li').filter({ hasText: new RegExp(`^${caseTypeData.coaType}$`) }).click();
        await side.getByText('Open', { exact: true }).click();
        await side.getByText('None', { exact: true }).click();
        await side.locator('textarea[formcontrolname="dispositionExplain"]').fill(explain);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseCoaEntry\/?$/i.test(apiPath(r))),
            side.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `COA entry save: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect([body.data.coaType, body.data.disposition, body.data.resolution, body.data.dispositionExplain])
            .toEqual([caseTypeData.coaType, 'Open', 'None', explain]);
        await expect(side).toBeHidden();
        await expect(this.coaRow(explain)).toHaveCount(1);
        return body.data.id;
    }

    // Persisted entry (after reopen): one row with its type, disposition and resolution
    async expectCoaEntry(explain) {
        const row = this.coaRow(explain);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(caseTypeData.coaType);
        await expect(row).toContainText('Open');
        await expect(row).toContainText('None');
    }

    /** Deletes only the test's own COA entry (row with its unique text); the DELETE must target its id. */
    async deleteOwnCoaEntry(explain, id) {
        await this.startEditing();
        const row = this.coaRow(explain);
        await expect(row).toHaveCount(1);
        await row.locator('button[ptooltip="Delete"]').click();
        const dialog = this.page.getByRole('alertdialog').filter({ hasText: 'delete this COA entry' });
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/CaseCoaEntry\/\d+$/i.test(apiPath(r))),
            dialog.getByRole('button', { name: 'Yes' }).click(),
        ]);
        expect(Number(apiPath(response).split('/').pop()), 'delete targeted another COA entry').toBe(id);
        expect(response.ok() && (await response.json()).succeeded, `COA entry delete: HTTP ${response.status()}`).toBeTruthy();
        await expect(this.page.locator('.p-toast-message').filter({ hasText: 'COA entry deleted successfully' })).toBeVisible();
        await expect(row).toHaveCount(0);
    }

    // The header button of the case type ('Accident Details' / 'Accident Info' / 'COA Details') is present
    async expectHeaderButton() {
        await expect(this.page.getByRole('button', { name: this.profile.detailsButton, exact: true })).toBeVisible();
    }
}

module.exports = { CaseTypeDetailsTab };
