const caseTypeData = require('../../data/caseTypeData.json');
const { ownRecordTracker } = require('./ownRecords');
const { requireCaseNo } = require('../../config/testCase');
const { Menu } = require('../../pages/Menu');

const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261210064327123

// Clearly labelled, unique plaintiff of a case created by a test: 'Test Automation' '<PI|Civil|Employment> Case <stamp>'
const uniqueCaseParty = (profile) => ({
    firstName: caseTypeData.plaintiffFirstNamePrefix,
    lastName: `${profile.tag} ${caseTypeData.plaintiffLastNamePrefix} ${stamp()}`,
});

// Unique text for the case-type details (PI accident description, Civil accident description, COA facts: max 400)
const uniqueDetailsText = (profile, label) => `${caseTypeData.detailsTextPrefix} - ${profile.tag} - ${label} - ${stamp()}`;

const uniqueCoaExplain = (label) => `${caseTypeData.coaExplainPrefix} - ${label} - ${stamp()}`;

// Defendant of a case created by the test: 'Test Automation' 'Defendant <tag> <stamp>' with a unique comment
const uniqueDefendant = (profile) => {
    const s = stamp();
    return {
        firstName: caseTypeData.defendantFirstName,
        lastName: `${caseTypeData.defendantLastNamePrefix} ${profile.tag} ${s}`,
        comment: `${caseTypeData.defendantCommentPrefix} - ${profile.tag} - ${s}`,
    };
};

const uniqueCaseNote = (profile, label) => `${caseTypeData.caseNotePrefix} - ${profile.tag} - ${label} - ${stamp()}`;

// Settlement values: legal fee 1 (description max 20 characters) and a unique comment
const uniqueSettlement = (profile, label) => ({
    description: caseTypeData.settlementFeeDescription,
    gross: caseTypeData.settlementGross,
    pct: caseTypeData.settlementFeePct,
    comment: `${caseTypeData.settlementCommentPrefix} - ${profile.tag} - ${label} - ${stamp()}`,
});

/**
 * Removes, after each test, exactly the cases that test created: the ids of its own POST /api/CaseFile responses
 * (Next on the wizard's first step already saves the case, so a test failing later still leaves one). The app's
 * case delete (DELETE /api/Case/<id>, the Recent Cases 'Delete' action) is a soft delete that can be restored.
 */
const caseTracker = () => ownRecordTracker({
    kind: 'Case', createApi: /\/api\/CaseFile\/?$/i, marker: '"caseNumber":"',
    deletePath: (id) => `/api/Case/${id}`,
    deleted: (response) => response.ok(),
    deleteParams: {},
});

/** The environment's dedicated automation case of the profile's case type (fails clearly when not provisioned). */
const dedicatedCaseNo = (profile) => {
    requireCaseNo(profile.caseNo);
    return profile.caseNo;
};

// Unique, clearly labelled text of a module's test record: '<prefix> - <tag> - <label> - <stamp>'
const uniqueText = (prefix, profile, label) => `${prefix} - ${profile.tag} - ${label} - ${stamp()}`;

/** Opens the profile's dedicated automation case from the dashboard search; returns its case id. */
const openDedicatedCase = async (page, profile) => {
    await page.goto('/dashboard');
    await new Menu(page).searchForCase(dedicatedCaseNo(profile));
    return Number((page.url().match(/case-overview\/(\d+)/) || [])[1]);
};

module.exports = { uniqueCaseParty, uniqueDetailsText, uniqueCoaExplain, uniqueDefendant, uniqueCaseNote, uniqueSettlement, caseTracker, dedicatedCaseNo, uniqueText, openDedicatedCase };
