const { test } = require("@playwright/test");
const letterData = require("../../../data/letterData.json");
const { openCaseLetters } = require("../../utils/letterSetup");


test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
});


test.describe('Compose Letter', () => {
    test('Compose Letter @smoke', async ({ page }) => {
        const { letters } = await openCaseLetters(page);
        await letters.downloadTemplate(letterData.template);
    })
})
