const { test, expect } = require('@playwright/test');
const { caseTypeProfiles } = require('../../config/caseTypeProfiles');
const { defineCaseTypeSmoke } = require('./caseTypeSmoke');
const { defineCaseTypeFeatures } = require('./caseTypeFeatures');
const { Menu } = require('../../pages/Menu');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { CaseTypeDetailsTab } = require('../../pages/case/CaseTypeDetailsTab');
const { uniqueDetailsText, uniqueCoaExplain, dedicatedCaseNo } = require('../utils/caseTypeSetup');

const profile = caseTypeProfiles.employment;

// Common case smoke (creation, dashboard, notes, tasks, events, activity, docs, parties) on the Employment automation case
defineCaseTypeSmoke(profile);

// Defendant, Edit Case, Medical Provider, Med Index and Settlement (same screens on every non-WCAB case type)
defineCaseTypeFeatures(profile);

// Books and Team Chat: tests/caseTypes/books.spec.js and teamChat.spec.js (all four case types)

// Employment Law only: the 'COA' tab (Cause of Action, read-only until Edit), on the dedicated automation case
test.describe(`[${profile.tag}] Employment Law Cause of Action`, () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
        await new Menu(page).searchForCase(dedicatedCaseNo(profile));
    });

    test(`[${profile.tag}] Update Cause of Action Facts From COA Tab @smoke`, async ({ page }) => {
        const caseTabs = new CaseTabs(page);
        const coa = new CaseTypeDetailsTab(page, profile);
        const facts = uniqueDetailsText(profile, 'COA Tab');
        await coa.open(caseTabs);
        await coa.updateDetailsText(facts);
        await coa.reopen(caseTabs);
        await coa.expectDetailsText(facts);
    });

    // A COA entry is saved on its own (side panel Save); the test adds one with a unique explanation, checks it after a
    // reload and deletes exactly that entry (by its id) - the cleanup removes it if a step fails.
    let ownEntry = null;
    test.afterEach(async ({ page }) => {
        if (!ownEntry) return;
        const { id, explain } = ownEntry;
        ownEntry = null;
        try {
            const coa = new CaseTypeDetailsTab(page, profile);
            await page.goto('/dashboard');
            await new Menu(page).searchForCase(dedicatedCaseNo(profile));
            await coa.open(new CaseTabs(page));
            if (await coa.coaRow(explain).count()) await coa.deleteOwnCoaEntry(explain, id);
        } catch (e) { console.warn(`Cleanup: could not delete own COA entry ${id} '${explain}': ${e.message.split('\n')[0]}`); }
    });

    test(`[${profile.tag}] COA Entry: add, view, delete @smoke`, async ({ page }) => {
        const caseTabs = new CaseTabs(page);
        const coa = new CaseTypeDetailsTab(page, profile);
        const explain = uniqueCoaExplain('Entry');
        await coa.open(caseTabs);
        const id = await coa.addOwnCoaEntry(explain);
        ownEntry = { id, explain };
        await coa.reopen(caseTabs);
        await coa.expectCoaEntry(explain);
        await coa.deleteOwnCoaEntry(explain, id);
        ownEntry = null;
        await coa.reopen(caseTabs);
        await expect(coa.coaRow(explain)).toHaveCount(0);
    });
});
