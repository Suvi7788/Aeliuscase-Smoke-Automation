const { test } = require("@playwright/test");
const { RolodexPage } = require("../../pages/rolodex/RolodexPage");
const rolodexData = require("../../data/rolodexData.json");

// Views only the dedicated automation company (fixed automation name, created once when missing).

test.describe('Edit Rolodex Company', () => {
    test('View Rolodex Company', async ({ page }) => {
        const rolodex = new RolodexPage(page);
        await rolodex.open();
        const own = await rolodex.ensureOwnCompany(rolodexData.companyType, rolodexData.ownCompany);
        await rolodex.viewCompany(own, rolodexData.ownCompany);
    });
});
