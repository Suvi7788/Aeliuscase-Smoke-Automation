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
    uat: { AE00147: 'AE00116' }, // UAT: "AE00116 - Automation vs DO NOT DELETE" (confirmed in UAT)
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

module.exports = { ENV, resolveCaseNo, caseOptionName };
