const { test } = require('@playwright/test');
const { caseTypeProfiles } = require('../../config/caseTypeProfiles');
const { defineCaseTypeSmoke } = require('./caseTypeSmoke');
const { defineCaseTypeFeatures } = require('./caseTypeFeatures');
const { Menu } = require('../../pages/Menu');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { CaseTypeDetailsTab } = require('../../pages/case/CaseTypeDetailsTab');
const { uniqueDetailsText, dedicatedCaseNo } = require('../utils/caseTypeSetup');

const profile = caseTypeProfiles.pi;

// Common case smoke (creation, dashboard, notes, tasks, events, activity, docs, parties) on the PI automation case
defineCaseTypeSmoke(profile);

// Defendant, Edit Case, Medical Provider, Med Index and Settlement (same screens on every non-WCAB case type)
defineCaseTypeFeatures(profile);

// Books and Team Chat: tests/caseTypes/books.spec.js and teamChat.spec.js (all four case types)

// Personal Injury only: the 'Accident' tab (Accident Intake form). Updates the dedicated automation case's own intake
// with a unique accident description (Date/Time of Incident are filled first when the case has none yet).
test.describe(`[${profile.tag}] Personal Injury Accident Intake`, () => {
    test(`[${profile.tag}] Update Accident Intake From Accident Tab @smoke`, async ({ page }) => {
        const caseTabs = new CaseTabs(page);
        const accident = new CaseTypeDetailsTab(page, profile);
        const description = uniqueDetailsText(profile, 'Accident Tab');
        await page.goto('/dashboard');
        await new Menu(page).searchForCase(dedicatedCaseNo(profile));
        await accident.open(caseTabs);
        await accident.updateDetailsText(description);
        await accident.reopen(caseTabs);
        await accident.expectDetailsText(description);
    });
});
