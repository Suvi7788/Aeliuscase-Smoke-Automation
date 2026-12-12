const { test } = require("@playwright/test");
const { RolodexPage } = require("../../pages/rolodex/RolodexPage");
const rolodexData = require("../../data/rolodexData.json");

// Views only the dedicated automation person (fixed automation name, created once when missing).

test.describe('Edit Rolodex Company', () => {
    test('Edit Rolodex Person', async ({ page }) => {
        const rolodex = new RolodexPage(page);
        await rolodex.open();
        const own = await rolodex.ensureOwnPerson(rolodexData.ownPersonFirstName, rolodexData.ownPersonLastName);
        await rolodex.viewPerson(own, rolodexData.ownPersonFirstName, rolodexData.ownPersonLastName);
    });
});
