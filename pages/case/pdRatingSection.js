const { expect } = require("@playwright/test");
const SettlementSection = require("./SettlementSection");

/**
 * Settlements -> PD Ratings sub-panel. A rating is identified by its unique rating string (never by position);
 * delete also checks the id shown in the confirmation.
 * The Doctor list holds the doctors of the case's Medical Provider parties; selecting a "Type of RPT" first filters
 * that list by doctor type (empty for providers without one), so the doctor is selected first.
 */
class PDRatingSection {
    constructor(page) {
        this.page = page;
        this.settlement = new SettlementSection(page);
        this.title = page.locator('span:not(.p-button-label)', { hasText: /^PD Ratings$/ });
        this.newPdRatingBtn = page.locator('button[ptooltip="New Pd Rating"]');
        this.form = page.locator('.p-sidebar').filter({ has: page.locator('textarea[formcontrolname="recommandations"]') });
        this.recommendations = this.form.locator('textarea[formcontrolname="recommandations"]');
    }

    row(ratingString) {
        return this.page.getByRole('row').filter({ hasText: ratingString });
    }

    async open() {
        await this.settlement.openPDRatings();
        await expect(this.title).toBeVisible();
    }

    // Opens the settlement panel and PD Ratings; returns the doctor of the test's own Medical Provider party
    async openWithOwnDoctor(providerId) {
        const doctors = this.page.waitForResponse(r => r.url().includes('/api/Settlements/GetAllDocters'));
        await this.settlement.openFromCase();
        const list = (await (await doctors).json()).data || [];
        const own = list.find(d => d.medicalProviderId === providerId);
        expect(own && own.docterName, `the test's Medical Provider party ${providerId} has no doctor`).toBeTruthy();
        await this.open();
        return { id: providerId, name: own.docterName };
    }

    async reopen() {
        await this.page.reload();
        await this.settlement.openFromCase();
        await this.open();
    }

    async pick(formControl, optionText) {
        await this.form.locator(`p-dropdown[formcontrolname="${formControl}"]`).click();
        await this.page.locator('li.p-dropdown-item').filter({ hasText: optionText }).first().click();
    }

    // doctor = { id, name } of the test's own Medical Provider party
    async createOwnPdRating({ ratingString, rptType, pdRating, recommendation }, doctor) {
        await this.newPdRatingBtn.click();
        await expect(this.form).toBeVisible();
        const t = new Date();
        await this.form.locator('input[formcontrolname="reportedDate"]')
            .fill(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`);
        await this.pick('doctorId', doctor.name);
        await this.pick('rptType', rptType);
        await this.form.locator('input[formcontrolname="ratingString"]').fill(ratingString);
        await this.form.locator('input[formcontrolname="pdRating"]').fill(pdRating);
        await this.recommendations.fill(recommendation);
        const body = await this.save('POST', /\/api\/Settlements\/AddNewPdRating$/, 'PD Rating was successfully Added');
        expect(body.data.docterId, 'PD rating was not saved with the test-owned doctor').toBe(doctor.id);
        await expect(this.row(ratingString)).toHaveCount(1);
        return body.data;
    }

    async save(method, api, toast) {
        const invalid = await this.form.locator('[formcontrolname].ng-invalid').evaluateAll(es => es.map(e => e.getAttribute('formcontrolname')));
        expect(invalid, `PD rating form has invalid fields: ${invalid.join(', ')}`).toEqual([]);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === method && api.test(new URL(r.url()).pathname)),
            this.form.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `PD rating save failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(this.page.locator('div.p-toast-detail', { hasText: toast }).first()).toBeVisible();
        await expect(this.form).toBeHidden();
        return body;
    }

    async expectOwnPdRating(ratingString, pdRating, recommendation) {
        await expect(this.row(ratingString)).toHaveCount(1);
        await expect(this.row(ratingString)).toContainText(recommendation);
        await expect(this.row(ratingString)).toContainText(pdRating);
    }

    // Options -> item on the own row; retried because the list refreshes after changes
    async openMenuItem(ratingString, item) {
        await expect(this.row(ratingString)).toHaveCount(1);
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) await this.row(ratingString).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            await menuItem.click({ timeout: 3000 });
            await expect(this.form).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    async viewOwnPdRating(ratingString, recommendation, doctor) {
        await this.openMenuItem(ratingString, 'View PD Rating');
        await expect(this.form).toContainText('View PD Rating');
        const rs = this.form.locator('input[formcontrolname="ratingString"]');
        await expect(rs).toHaveValue(ratingString);
        await expect(rs).toBeDisabled();
        await expect(this.recommendations).toHaveValue(recommendation);
        await expect(this.form.locator('p-dropdown[formcontrolname="doctorId"]')).toContainText(doctor.name);
        await this.form.getByRole('button', { name: /Close/ }).first().click();
        await expect(this.form).toBeHidden();
    }

    async updateOwnRecommendation(ratingString, recommendation) {
        await this.openMenuItem(ratingString, 'Edit PD Rating');
        await expect(this.form.locator('input[formcontrolname="ratingString"]')).toHaveValue(ratingString);
        await this.recommendations.fill(recommendation);
        await this.save('PUT', /\/api\/Settlements\/UpdatePdRating$/, 'PD Rating was successfully Updated');
    }

    async expectNoPdRating(ratingString) {
        await expect(this.row(ratingString)).toHaveCount(0);
    }

    async deleteOwnPdRating(ratingString, id) {
        await expect(this.row(ratingString)).toHaveCount(1);
        await this.row(ratingString).locator('button[ptooltip="Delete PdRating"]').click();
        const confirm = this.page.getByRole('alertdialog').filter({ hasText: `Delete PD Rating ID : ${id}?` });
        await expect(confirm).toBeVisible();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && new URL(r.url()).pathname.endsWith(`/api/Settlements/DeletePdRating/${id}`)),
            confirm.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `Delete PD rating ${id} failed`).toBeTruthy();
        await expect(this.row(ratingString)).toHaveCount(0);
    }
}

module.exports = PDRatingSection;
