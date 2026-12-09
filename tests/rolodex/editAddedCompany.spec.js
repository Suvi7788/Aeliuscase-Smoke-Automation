const { test, expect } = require("@playwright/test");
const { RolodexPage } = require("../../pages/rolodex/RolodexPage");
const rolodexData = require("../../data/rolodexData.json");

// Edits only the dedicated automation company (fixed automation name, created once when missing).

test.describe('Edit Rolodex Company', () => {
    test('Edit Rolodex Company', async ({ page }) => {
        const rolodex = new RolodexPage(page);
        const comment = `${rolodexData.editPrefix} ${Date.now()}`;
        await rolodex.open();
        const own = await rolodex.ensureOwnCompany(rolodexData.companyType, rolodexData.ownCompany);
        await rolodex.editCompanyComment(own, comment);
        // Persistence: the new comment is shown after a reload
        await rolodex.open();
        await rolodex.search(rolodexData.ownCompany);
        const view = await rolodex.viewCompany(rolodex.exactRow(rolodexData.ownCompany, rolodexData.companyType), rolodexData.ownCompany);
        await expect(view.locator('textarea[formcontrolname="comments"]')).toHaveValue(comment);
    });
});
