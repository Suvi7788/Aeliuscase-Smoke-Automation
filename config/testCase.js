// Environment-aware test case resolution.
//
// Existing test data refers to the automation case by a *logical* case number (AE00147).
// The real case number of "Automation vs DO NOT DELETE" differs per environment, so the
// logical number is resolved here before the case is searched or selected.
//
// Contains only case identifiers — never credentials.

const ENV = process.env.ENV || 'qa';

const caseAliases = {
    qa: {},
    uat: {
        AE00147: 'AE00116', // UAT: "AE00116 - Automation vs DO NOT DELETE" (confirmed in UAT)
        // Dedicated automation cases of the other case types (created by the automation user, 2026-12-10)
        'AUTOMATION-PI': 'PI002545594',         // "Test Automation PI DO NOT DELETE vs No Defendant" (case id 968)
        'AUTOMATION-CIVIL': 'CV002545598',      // "Test Automation Civil DO NOT DELETE vs No Defendant" (case id 972)
        'AUTOMATION-EMPLOYMENT': 'EL002545599', // "Test Automation Employment DO NOT DELETE vs No Defendant" (case id 973)
    },
    reg: {},
};

function resolveCaseNo(caseNo) {
    return (caseAliases[ENV] && caseAliases[ENV][caseNo]) || caseNo;
}

function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Matches an autocomplete option whose label starts with "<caseNo> - ",
// so "AE00116 - ..." matches but sub-cases like "AE00116-2 - ..." do not.
function caseOptionName(caseNo) {
    return new RegExp(`^${escapeRegExp(caseNo)} - `);
}

// A logical case number that MUST be provisioned for this environment (the dedicated case-type automation cases
// exist only where they were created): fails clearly instead of searching for an unknown case number.
function requireCaseNo(caseNo) {
    if (!(caseAliases[ENV] && caseAliases[ENV][caseNo])) {
        throw new Error(`No dedicated automation case '${caseNo}' is configured for ENV=${ENV} (config/testCase.js)`);
    }
    return caseAliases[ENV][caseNo];
}

module.exports = { ENV, resolveCaseNo, requireCaseNo, caseOptionName };
