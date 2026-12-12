const { expect } = require('@playwright/test');

/**
 * Shared behaviour of the Create Note / Task / Event panels.
 * The panel opens as a sidebar on dashboards and inline (split view) on list tabs, so it is located as the
 * innermost container holding both the Save toolbar and a field that identifies the form.
 */
class RecordPanel {
    constructor(page, identifyingField) {
        this.page = page;
        this.root = page.locator('div')
            .filter({ has: page.getByRole('toolbar').filter({ has: page.getByRole('button', { name: 'Save', exact: true }) }) })
            .filter({ has: identifyingField })
            .last();
        this.saveBtn = this.root.getByRole('button', { name: 'Save', exact: true });
    }

    async expectOpen() {
        await expect(this.root).toBeVisible();
    }

    // 'Record time for ...' is ticked by default and makes 'Hours *' mandatory (and would create a billing entry).
    // PrimeNG keeps the real input visually hidden: read its state, toggle via the visible label.
    // Returns true when the form enforces time recording (e.g. a task created from a document: the box is ticked
    // and disabled), so the caller must enter hours.
    async untickTimeRecording(label) {
        const checkbox = this.root.getByRole('checkbox', { name: label });
        if (!await checkbox.count() || !await checkbox.isChecked()) return false;
        if (!await checkbox.isEnabled()) return true;
        await this.root.getByText(label, { exact: true }).click();
        await expect(checkbox).not.toBeChecked();
        return false;
    }

    // The forms do not always show a message for invalid input and Save then silently does nothing:
    // fail fast with the offending form-control names instead of waiting for an API call that never comes
    async expectNoInvalidFields() {
        const invalid = await this.root.evaluate(p =>
            [...p.querySelectorAll('[formcontrolname].ng-invalid')].map(e => e.getAttribute('formcontrolname')));
        expect(invalid, `Form has invalid fields: ${invalid.join(', ')}`).toEqual([]);
    }

    // Click Save, wait for the API call matched by isCreateRequest(request), assert success and panel closed
    async saveAndVerify(isCreateRequest, what) {
        await this.expectNoInvalidFields();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => isCreateRequest(r.request())),
            this.saveBtn.click(),
        ]);
        const detail = response.ok() ? '' : `: ${(await response.text().catch(() => '')).slice(0, 500)}`;
        expect(response.ok(), `${what} API ${response.url()} returned ${response.status()}${detail}`).toBeTruthy();
        await expect(this.root).toBeHidden();
        return response;
    }
}

module.exports = { RecordPanel };
