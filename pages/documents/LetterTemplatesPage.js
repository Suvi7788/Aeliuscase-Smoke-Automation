const { expect } = require('@playwright/test');

const FIXTURE = 'tests/fixtures/testLetterTemplate.docx';
const FIXTURE_NAME = /^testLetterTemplate/i;

/**
 * Firm letter template library (Documents -> Letter Templates).
 *
 * The library is shared by the whole firm and the rows show no uploader, so a test only ever deletes a template it
 * uploaded itself in the same test: the template that was NOT in the library before the upload (API diff) and is
 * named after the automation fixture.
 */
class LetterTemplatesPage {
    constructor(page) {
        this.page = page;
        this.rows = page.getByRole('row');
    }

    // Opens the library and returns the template names the app loaded (GET /api/Letters/AllTemplates)
    async open() {
        const loaded = this.page.waitForResponse(r => r.request().method() === 'GET' && /\/api\/Letters\/AllTemplates/i.test(r.url()));
        const menuItem = this.page.getByRole('menuitem', { name: 'Letter Templates' });
        await expect(async () => {
            if (!await menuItem.isVisible()) await this.page.getByRole('menuitem', { name: 'Document' }).click({ timeout: 5000 });
            await menuItem.click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
        const response = await loaded;
        expect(response.ok(), `letter templates: HTTP ${response.status()}`).toBeTruthy();
        const names = (await response.json()).data.map(t => t.name);
        // rows are rendered once the first template name is shown
        if (names.length) await expect.poll(() => this.rowIndexOf(names[0])).toBeGreaterThanOrEqual(0);
        return names;
    }

    // Index of the row whose (input-held) name is exactly `name`, -1 if none
    async rowIndexOf(name) {
        return this.rows.evaluateAll((rows, n) => rows.findIndex(r => [...r.querySelectorAll('input')].some(i => i.value === n)), name);
    }

    // Uploads the fixture template and returns the name of the ONE template it added
    async uploadOwnTemplate() {
        const before = await this.open();
        await this.page.locator('button[ptooltip="Upload new letter templates"]').click();
        const [chooser] = await Promise.all([
            this.page.waitForEvent('filechooser'),
            this.page.getByRole('button', { name: 'Add More' }).click(),
        ]);
        await chooser.setFiles(FIXTURE);
        const dialog = this.page.getByRole('dialog').filter({ hasText: 'Upload Letter Templates' });
        await expect(dialog.getByRole('row').filter({ hasText: 'testLetterTemplate' })).toBeVisible();
        // the file may start uploading on its own (Start Upload then becomes disabled)
        const startUpload = dialog.getByRole('button', { name: 'Start Upload' });
        if (await startUpload.isEnabled()) await startUpload.click();
        await expect(dialog.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow', '100');
        // the app labels this button 'Comfirm All' (typo); accept either spelling. Confirming records the upload.
        const recorded = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/Letters\/Upload\/Record/i.test(new URL(r.url()).pathname));
        await this.page.getByRole('button', { name: /^Co[nm]firm All$/ }).click();
        expect((await recorded).ok(), 'letter template upload').toBeTruthy();
        await expect(this.page.getByText('File Uploaded Successfully').first()).toBeVisible();

        await this.page.goto('/dashboard');
        const after = await this.open();
        const added = after.filter(n => !before.includes(n) && FIXTURE_NAME.test(n));
        expect(added, 'exactly one new automation letter template').toHaveLength(1);
        return added[0];
    }

    // Deletes the template this test uploaded (see uploadOwnTemplate) and checks it is gone after reloading
    async deleteOwnTemplate(name) {
        expect(name, 'only automation fixture templates are deleted').toMatch(FIXTURE_NAME);
        const index = await this.rowIndexOf(name);
        expect(index, `template '${name}' listed`).toBeGreaterThanOrEqual(0);
        await this.rows.nth(index).locator('button:has(.pi-trash)').click();
        await expect(this.page.getByRole('alertdialog')).toContainText(`delete file - ${name}`);
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/Letters\/DeleteTemplate/i.test(r.url()));
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed/ }).click();
        expect((await deleted).ok(), 'letter template delete').toBeTruthy();
        await expect(this.page.getByText(`Document - ${name} deleted successfully`).first()).toBeVisible();
        await this.page.goto('/dashboard');
        expect(await this.open(), 'template removed from the library').not.toContain(name);
    }
}

module.exports = { LetterTemplatesPage };
