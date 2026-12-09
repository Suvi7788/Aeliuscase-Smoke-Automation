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

test.describe('DownloadComposedLetter', () => {
    test('DownloadComposedLetter @smoke', async ({ page }) => {
        const { letters } = await openCaseLetters(page);
        const letter = await letters.composeOwnLetter(letterData.template, uniqueLetterSubject('Download'));
        own.track(letter);
        await letters.downloadOwnLetter(letter);
        await letters.deleteOwnLetter(letter);
        own.untrack(letter);
    })
})
