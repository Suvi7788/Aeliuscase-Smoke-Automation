const { expect } = require("@playwright/test");
const SettlementSection = require("./SettlementSection");

/**
 * Settlement > Cost sub-panel: the case's check list for the selected injury and the
 * "New Check Request" (Request General Check) sidebar.
 */
class CostSection {
    constructor(page) {
        this.page = page;
        this.settlement = new SettlementSection(page);
        this.requestGenaralCheckBtn = page.getByRole('button', { name: 'Request General Check' });
        this.form = page.locator('.p-sidebar').filter({ hasText: 'New Check Request' });
        this.payableTo = this.form.locator('p-dropdown[formcontrolname="payableToId"]');
        this.neededDate = this.form.locator('input[formcontrolname="neededDate"]');
        this.amount = this.form.locator('#amountInput');
        this.description = this.form.locator('textarea[formcontrolname="description"]');
        this.saveBtn = this.form.getByRole('button', { name: 'Save', exact: true });
        // The app's API calls carry the session's bearer token; remember it for leftover cleanup
        this.auth = null;
        page.on('request', (request) => {
            const header = request.headers().authorization;
            if (header && /\/api\//.test(request.url())) { this.auth = header; this.apiOrigin = new URL(request.url()).origin; }
        });
    }

    async open() {
        await this.settlement.open();
        await this.settlement.openCosts();
        await expect(this.requestGenaralCheckBtn).toBeVisible();
    }

    // Reload so the Cost list comes from the server again
    async reopen() {
        await this.page.reload();
        await this.settlement.openFromCase();
        await this.settlement.openCosts();
        await expect(this.requestGenaralCheckBtn).toBeVisible();
    }

    static isoDate(daysFromNow) {
        const date = new Date();
        date.setDate(date.getDate() + daysFromNow);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }

    /**
     * Requests a general check payable to the case's own applicant, with a unique description.
     * Returns the saved record (id from the save response).
     */
    async requestOwnGeneralCheck({ payableTo, amount, description, neededInDays = 2 }) {
        await this.requestGenaralCheckBtn.click();
        await expect(this.form).toBeVisible();
        await this.payableTo.locator('.p-dropdown-trigger').click();
        await this.page.getByRole('option', { name: payableTo, exact: true }).click();
        await expect(this.payableTo).toContainText(payableTo);
        await this.neededDate.fill(CostSection.isoDate(neededInDays));
        await this.amount.fill(String(amount));
        await this.description.fill(description);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/Settlements\/AddNewSettlementsCost$/.test(r.url())),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(body.succeeded, `Check request was not saved: ${JSON.stringify(body.errors)}`).toBe(true);
        expect(body.data.description).toBe(description);
        await expect(this.page.locator('.p-toast-message').filter({ hasText: 'Record has been saved successfully' })).toBeVisible();
        await expect(this.form).toBeHidden();
        return body.data;
    }

    /** Persistence: the requested check is listed in the Cost panel (reloaded from the server). */
    async expectOwnCheckRequest(id, amount) {
        const row = this.page.getByRole('row').filter({ hasText: new RegExp(`(^|\\s)${id}(\\s|$)`) });
        await expect(row, `Check request ${id} was saved but is not listed in the Cost panel`).toHaveCount(1);
        await expect(row).toContainText(`$${Number(amount).toFixed(2)}`);
    }

    /**
     * Removes an own check request by id. The Cost panel offers no row for a pending request, so
     * this calls the app's own delete endpoint with the session's token. Only ids returned by
     * requestOwnGeneralCheck may be passed here.
     */
    async deleteOwnCheckRequest(id, description) {
        expect(this.auth, 'No API session captured for cleanup').toBeTruthy();
        const response = await this.page.request.delete(`${this.apiOrigin}/api/Settlements/DeleteSettlementsCost/${id}`, { headers: { authorization: this.auth } });
        const body = await response.json();
        expect(body.succeeded, `Check request ${id} was not deleted`).toBe(true);
        expect(body.data.id).toBe(id);
        expect(body.data.description).toBe(description);
    }
}

module.exports = CostSection;
