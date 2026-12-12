const { expect } = require("@playwright/test");

/**
 * The Add / Edit Activity side panel on the case Activity tab.
 * Scoped to the panel that holds the summary editor, so other Save buttons on the page are never used.
 */
class ActivityForm {
    constructor(page) {
        this.page = page;
        this.panel = page.locator('div')
            .filter({ has: page.locator('p-editor[formcontrolname="summary"]') })
            .filter({ has: page.getByRole('button', { name: 'Save' }) })
            .last();
        this.activityTypeDropdown = this.panel.locator('p-dropdown[formcontrolname="activityCategory"]');
        this.summaryEditor = this.panel.locator('p-editor[formcontrolname="summary"] .ql-editor[contenteditable="true"]');
        this.recordTimeInput = this.panel.locator('p-checkbox[formcontrolname="recordTime"] input');
        this.recordTimeLabel = this.panel.getByText('Record time for this Activity', { exact: true });
        this.saveBtn = this.panel.getByRole('button', { name: 'Save' });
    }

    async expectOpen() {
        await expect(this.summaryEditor).toBeVisible();
    }

    async selectActivityType(type = 'Case') {
        await this.activityTypeDropdown.click();
        await this.page.getByRole('option', { name: type, exact: true }).click();
        await expect(this.activityTypeDropdown).toContainText(type);
    }

    async fillSummary(text) {
        await this.summaryEditor.fill(text);
        await expect(this.summaryEditor).toHaveText(text);
    }

    /** The smoke activity records no billable time, so no time entry is created for it. */
    async untickRecordTime() {
        if (await this.recordTimeInput.isChecked()) await this.recordTimeLabel.click();
        await expect(this.recordTimeInput).not.toBeChecked();
    }

    /** Saves and waits for the API to accept the change. method is POST for a new activity, PUT for an edit. */
    async saveAndWait(method) {
        const saved = this.page.waitForResponse(r => r.request().method() === method && /\/api\/CaseActivity$/i.test(new URL(r.url()).pathname));
        await this.saveBtn.click();
        const response = await saved;
        expect(response.ok(), `${method} /api/CaseActivity returned HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json().catch(() => ({}));
        expect(body.succeeded, `${method} /api/CaseActivity did not succeed: ${JSON.stringify(body.errors)}`).toBe(true);
        await expect(this.summaryEditor).toBeHidden();
    }
}
module.exports = { ActivityForm };
