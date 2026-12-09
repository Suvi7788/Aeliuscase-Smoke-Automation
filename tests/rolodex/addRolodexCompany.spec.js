const { test } = require("@playwright/test");
const { RolodexPage } = require("../../pages/rolodex/RolodexPage");
const rolodexData = require("../../data/rolodexData.json");

// Adds one uniquely named, clearly labelled automation company (the app has no Rolodex delete, so it stays).

test.describe('Add Rolodex Company', () => {
    test('Add Attorney Company', async ({ page }) => {
        const rolodex = new RolodexPage(page);
        const name = `${rolodexData.newCompanyPrefix} ${Date.now()}`;
        await rolodex.open();
        await rolodex.addCompany(rolodexData.companyType, name);
        // Persistence: listed after a reload
        await rolodex.open();
        await rolodex.expectListed(name, rolodexData.companyType);
    });
});
