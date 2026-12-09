const { test } = require("@playwright/test");
const letterData = require("../../../data/letterData.json");
const { uniqueLetterSubject, openCaseLetters, letterTracker } = require("../../utils/letterSetup");

const own = letterTracker();

test.beforeEach(async ({ page }) => {
    await page.goto("/dashboard");
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Compose Letter', () => {
    test('Compose Letter @smoke', async ({ page }) => {
        const { letters, caseTabs } = await openCaseLetters(page);
        const letter = await letters.composeOwnLetter(letterData.template, uniqueLetterSubject('Compose'));
        own.track(letter);
        await letters.expectOwnLetterCount(letter, caseTabs, 1);
        await letters.deleteOwnLetter(letter);
        own.untrack(letter);
    })
})
