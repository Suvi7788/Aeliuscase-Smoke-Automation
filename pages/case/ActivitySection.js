const { expect } = require("@playwright/test");
const { ActivityForm } = require("../components/ActivityForm");

/**
 * Case Activity tab. Every row action is scoped to a row found by its unique summary text,
 * so the tests only ever change activities they created themselves.
 */
class ActivitySection {
    constructor(page) {
        this.page = page;
        this.tabPanel = page.getByRole('tabpanel', { name: /Activity/ });
        this.activityBtn = page.locator('button[ptooltip="Add a Activity"]');
        this.viewDeletedActivitiesBtn = page.getByRole('button', { name: 'Show Deleted Activities' });
        this.form = new ActivityForm(page);
    }

    row(summary) {
        return this.tabPanel.getByRole('row').filter({ hasText: summary });
    }

    async expectOwnRow(summary) {
        await expect(this.row(summary)).toHaveCount(1, { timeout: 30000 });
    }

    /** Creates one manual 'Case' activity with the given unique summary and no time entry. */
    async addOwnActivity(summary) {
        await this.activityBtn.click();
        await this.form.expectOpen();
        await this.form.selectActivityType('Case');
        await this.form.fillSummary(summary);
        await this.form.untickRecordTime();
        await this.form.saveAndWait('POST');
        await this.expectOwnRow(summary);
    }

    /** Opens the edit panel of the activity with this summary, from the row pencil or the row Options menu. */
    async openEdit(summary, via = 'row') {
        await this.expectOwnRow(summary);
        const row = this.row(summary);
        if (via === 'options') {
            await expect(async () => {
                await row.locator('button[ptooltip="Options"]').click();
                await this.page.getByRole('menuitem', { name: 'Edit Activity' }).click({ timeout: 3000 });
            }).toPass({ timeout: 20000 });
        } else {
            await row.locator('button[ptooltip="Edit Activity"]').click();
        }
        await this.form.expectOpen();
        await expect(this.form.summaryEditor).toHaveText(summary);
    }

    async updateOwnActivity(summary, updatedSummary, via = 'row') {
        await this.openEdit(summary, via);
        await this.form.fillSummary(updatedSummary);
        await this.form.saveAndWait('PUT');
        await this.expectOwnRow(updatedSummary);
    }

    async deleteOwnActivity(summary) {
        await this.expectOwnRow(summary);
        await this.row(summary).locator('button:has(.pi-trash)').click();
        const dialog = this.page.getByRole('alertdialog');
        await expect(dialog).toContainText('Are you sure that you want to Delete?');
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/CaseActivity\/\d+$/i.test(new URL(r.url()).pathname));
        await dialog.getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok(), `DELETE /api/CaseActivity returned HTTP ${response.status()}`).toBeTruthy();
        await expect(this.row(summary)).toHaveCount(0, { timeout: 30000 });
    }

    /** Reloads the case and reopens the Activity tab, then checks how many rows carry the summary. */
    async expectPersistedCount(summary, caseTabs, count) {
        await this.page.reload();
        await caseTabs.open('activity');
        await expect(this.activityBtn).toBeVisible();
        await expect(this.row(summary)).toHaveCount(count, { timeout: 30000 });
    }

    /** The list toggles in place; the button then reads 'Hide Deleted Activities'. A click while the list refreshes is lost, so retry. */
    async viewDeletedActivities() {
        const hideBtn = this.page.getByRole('button', { name: 'Hide Deleted Activities' });
        await expect(async () => {
            if (!await hideBtn.isVisible()) await this.viewDeletedActivitiesBtn.click();
            await expect(hideBtn).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    async expectDeletedActivityListed(summary) {
        await expect(this.row(summary)).toHaveCount(1, { timeout: 30000 });
    }
}
module.exports = { ActivitySection };
