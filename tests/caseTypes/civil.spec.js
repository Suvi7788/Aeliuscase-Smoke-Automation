const { test } = require('@playwright/test');
const { caseTypeProfiles } = require('../../config/caseTypeProfiles');
const { defineCaseTypeSmoke } = require('./caseTypeSmoke');
const { defineCaseTypeFeatures } = require('./caseTypeFeatures');
const { Menu } = require('../../pages/Menu');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { CaseTypeDetailsTab } = require('../../pages/case/CaseTypeDetailsTab');
const { uniqueDetailsText, dedicatedCaseNo } = require('../utils/caseTypeSetup');

const profile = caseTypeProfiles.civil;

// Common case smoke (creation, dashboard, notes, tasks, events, activity, docs, parties) on the Civil automation case
defineCaseTypeSmoke(profile);

// Defendant, Edit Case, Medical Provider, Med Index and Settlement (same screens on every non-WCAB case type)
defineCaseTypeFeatures(profile);

// Books and Team Chat: tests/caseTypes/books.spec.js and teamChat.spec.js (all four case types)

// Civil only: the 'Civil' tab (Civil Accident Information, read-only until Edit). Updates the dedicated automation
// case's own accident description with a unique text.
test.describe(`[${profile.tag}] Civil Accident Information`, () => {
    test(`[${profile.tag}] Update Civil Accident Information From Civil Tab @smoke`, async ({ page }) => {
        const caseTabs = new CaseTabs(page);
        const civil = new CaseTypeDetailsTab(page, profile);
        const description = uniqueDetailsText(profile, 'Civil Tab');
        await page.goto('/dashboard');
        await new Menu(page).searchForCase(dedicatedCaseNo(profile));
        await civil.open(caseTabs);
        await civil.updateDetailsText(description);
        await civil.reopen(caseTabs);
        await civil.expectDetailsText(description);
    });
});
