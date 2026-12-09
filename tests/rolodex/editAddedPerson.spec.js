const { test, expect } = require("@playwright/test");
const { RolodexPage } = require("../../pages/rolodex/RolodexPage");
const rolodexData = require("../../data/rolodexData.json");

// Edits only the dedicated automation person (fixed automation name, created once when missing).

test.describe('Edit Rolodex Company', () => {
    test('Edit Rolodex Person', async ({ page }) => {
        const rolodex = new RolodexPage(page);
        const spouse = `${rolodexData.editPrefix} ${Date.now()}`;
        await rolodex.open();
        const own = await rolodex.ensureOwnPerson(rolodexData.ownPersonFirstName, rolodexData.ownPersonLastName);
        await rolodex.editPersonSpouse(own, spouse);
        // Persistence: the new value is shown after a reload
        await rolodex.open();
        await rolodex.search(rolodexData.ownPersonFirstName);
        const view = await rolodex.viewPerson(rolodex.exactRow(`${rolodexData.ownPersonFirstName} ${rolodexData.ownPersonLastName}`, 'Person'),
            rolodexData.ownPersonFirstName, rolodexData.ownPersonLastName);
        await expect(view.locator('input[formcontrolname="spouse"]')).toHaveValue(spouse);
    });
});
