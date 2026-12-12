const { Menu } = require('../../pages/Menu');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { LettersSection } = require('../../pages/case/lettersSection');
const caseData = require('../../data/caseData.json');
const letterData = require('../../data/letterData.json');

const uniqueLetterSubject = (label) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');
    return `${letterData.subjectPrefix} - ${label} - ${stamp}`;
};

const openCaseLetters = async (page) => {
    await new Menu(page).searchForCase(caseData.caseNo);
    const caseTabs = new CaseTabs(page);
    await caseTabs.open('letters');
    const letters = new LettersSection(page);
    await letters.waitForList();
    return { letters, caseTabs };
};

/** Tracks composed letters (by row text) a test created; cleanup() deletes any that are still listed. */
const letterTracker = () => {
    const own = new Set();
    return {
        track: (rowText) => own.add(rowText),
        untrack: (rowText) => own.delete(rowText),
        async cleanup(page) {
            if (!own.size) return;
            try {
                await page.goto('/dashboard');
                const { letters } = await openCaseLetters(page);
                for (const rowText of own) if (await letters.composedRow(rowText).count() === 1) await letters.deleteOwnLetter(rowText);
            } catch (e) {
                console.warn(`Letter cleanup failed, check case ${caseData.caseNo} for: ${[...own].join(' | ')}\n${e.message}`);
            }
            own.clear();
        },
    };
};

module.exports = { uniqueLetterSubject, openCaseLetters, letterTracker };
