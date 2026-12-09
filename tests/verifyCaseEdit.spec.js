const { test, expect } = require("@playwright/test");
const CaseEdit = require("../pages/case/CaseEdit");
const CaseSummarySection = require("../pages/case/CaseSummarySection");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");
const { Menu } = require("../pages/Menu");
const caseData = require("../data/caseData.json");

// Edits Other Staff of the automation case only, to the automation user, and always restores the original value.
test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test("Verify Case Edit", async ({ page }) => {
    const menu = new Menu(page);
    const caseDashboardSection = new CaseDashboardSection(page);
    const caseSummarySection = new CaseSummarySection(page);
    const caseEdit = new CaseEdit(page);
    await menu.searchForCase(caseData.caseNo);
    await caseDashboardSection.verifyNavigationToCase();
    await caseSummarySection.openCaseEdit();
    await caseEdit.expectOpen();
    const original = await caseEdit.otherStaffValue();
    try {
        await caseEdit.setOtherStaff(caseData.otherStaff);
        const saved = await caseEdit.saveCaseEdit();
        expect(saved.caseOtherStaffName).toBe(caseData.otherStaff);
        await caseEdit.verifyCaseEditSuccess();
        // Persistence: shown again after a reload
        await page.reload();
        await caseSummarySection.openCaseEdit();
        await caseEdit.expectOpen();
        await expect(caseEdit.otherStaff).toHaveValue(caseData.otherStaff);
    } finally {
        if (!await caseEdit.form.isVisible()) {
            await page.reload();
            await caseSummarySection.openCaseEdit();
            await caseEdit.expectOpen();
        }
        if (original) await caseEdit.setOtherStaff(original); else await caseEdit.clearOtherStaff();
        await caseEdit.saveCaseEdit();
    }
});
