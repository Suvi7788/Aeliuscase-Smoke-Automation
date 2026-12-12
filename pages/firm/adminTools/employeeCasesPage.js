const { expect } = require("@playwright/test");

// Admin / Tools -> Employee Cases: one row per user with a case count and List / Workload buttons
class EmployeeCasesPage {
    constructor(page) {
        this.page = page;
        this.employeeTable = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'User' }) });
        this.employeeRows = this.employeeTable.getByRole('row').filter({ has: page.getByRole('button', { name: 'List' }) });
        // The automation account's own row (read-only), instead of a hardcoded real user
        this.automationRow = this.employeeRows.filter({ has: page.getByRole('cell', { name: 'automation user', exact: true }) });
        this.printBtn = page.getByRole('button', { name: 'Print' });
    }

    async verifyEmployeeCasesListLoads() {
        await expect(this.employeeRows.first()).toBeVisible();
        expect(await this.employeeRows.count(), 'employees listed').toBeGreaterThan(0);
    }

    async verifyIndividualEmployeeCasesListLoads() {
        await expect(this.automationRow).toHaveCount(1);
        await this.automationRow.getByRole('button', { name: 'List' }).click();
        await expect(this.page.locator('span.header-title', { hasText: 'automation user' })).toBeVisible();
    }

    // The settings panel does not need closing; the old click on the page header was intercepted by the top menu
    // (it wraps onto two lines at 1280px and covers the header)
    async clickAwayFromAdminTools() {
        await this.verifyEmployeeCasesListLoads();
    }

    async printEmployeeCasesList() {
        await this.printBtn.first().click();
    }

    // The first Print opens a print preview ('Employee Open Cases - Summary', same users). Its Print button prints
    // through a temporary iframe that loads the generated printout (a blob document)
    async verifyPrintEmployeeCasesList() {
        const preview = this.page.getByRole('complementary').filter({ hasText: 'Employee Open Cases - Summary' });
        await expect(preview.getByRole('row').filter({ hasText: 'automation user' })).toBeVisible();
        const [printout] = await Promise.all([
            this.page.waitForRequest(r => r.url().startsWith('blob:')),
            this.page.waitForEvent('frameattached'),
            preview.getByRole('button', { name: 'Print' }).click(),
        ]);
        expect(printout.url(), 'printout generated').toMatch(/^blob:/);
    }

}
module.exports = { EmployeeCasesPage };
