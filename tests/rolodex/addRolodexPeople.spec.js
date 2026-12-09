const { test } = require("@playwright/test");
const { RolodexPage } = require("../../pages/rolodex/RolodexPage");
const rolodexData = require("../../data/rolodexData.json");

// Adds one uniquely named, clearly labelled automation person (the app has no Rolodex delete, so it stays).

test.describe('Add Rolodex Company', () => {
    test('Add Attorney Company', async ({ page }) => {
        const rolodex = new RolodexPage(page);
        const lastName = `${rolodexData.newPersonLastNamePrefix} ${Date.now()}`;
        await rolodex.open();
        await rolodex.addPerson(rolodexData.newPersonFirstName, lastName);
        // Persistence: listed after a reload
        await rolodex.open();
        await rolodex.expectListed(rolodexData.newPersonFirstName, lastName);
    });
});
