const { test } = require("@playwright/test");
const { Menu } = require("../../../pages/Menu");
const { CaseTabs } = require("../../../pages/case/CaseTabs");
const { LegalFormsSection } = require("../../../pages/case/legalFormsSection");
const caseData = require("../../../data/caseData.json");
const legalFormData = require("../../../data/legalFormData.json");

test.describe('View Legal Form', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });

    // Read-only: opens the configured library form
    test('View Legal Form From Case Dashboard', async ({ page }) => {
        await new Menu(page).searchForCase(caseData.caseNo);
        await new CaseTabs(page).open('legalForms');
        const legalForms = new LegalFormsSection(page);
        await legalForms.waitForList();
        await legalForms.viewForm(legalFormData.form);
    })
})
