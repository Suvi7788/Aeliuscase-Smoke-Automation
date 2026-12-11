// What differs between the case types the smoke pack covers besides WCAB (verified in UAT, 2026-12-10).
// Everything not listed here (Case Dashboard tiles, Notes, Tasks, Events, Docs, Activity, Parties, Books) is the same
// screen for every case type and is tested with the existing WCAB page objects.
//
// - label / typeOptionIndex / typeId: the 'Type' option of the New Case wizard. UAT lists 'Personal Injury' twice
//   (case type ids 3 and 11); existing PI cases use id 3, the first option.
// - numberPrefix: prefix of the generated File/Case Number.
// - wizardSteps: the steps of the New Case wizard after 'Case Details' (Next on Case Details already creates the case).
// - specificTab: the CaseTabs key of the case-type tab (WCAB: 'injury'); detailsButton: the case header button.
// - caseNo: logical number of the dedicated automation case (resolved per environment in config/testCase.js).

const caseTypeProfiles = {
    pi: {
        key: 'pi',
        tag: 'PI',
        label: 'Personal Injury',
        typeOptionIndex: 0,
        typeId: 3,
        numberPrefix: 'PI',
        wizardSteps: ['Case Details', 'Plaintiff Details', 'Accident Intake', 'Priors & Wrap-Up'],
        specificTab: 'accident',
        detailsButton: 'Accident Details',
        caseNo: 'AUTOMATION-PI',
    },
    civil: {
        key: 'civil',
        tag: 'Civil',
        label: 'Civil',
        typeOptionIndex: 0,
        typeId: 6,
        numberPrefix: 'CV',
        wizardSteps: ['Case Details', 'Plaintiff Details', 'Accident Info'],
        specificTab: 'civil',
        detailsButton: 'Accident Info',
        caseNo: 'AUTOMATION-CIVIL',
    },
    employment: {
        key: 'employment',
        tag: 'Employment',
        label: 'Employment Law',
        typeOptionIndex: 0,
        typeId: 7,
        numberPrefix: 'EL',
        wizardSteps: ['Case Details', 'Plaintiff Details', 'COA'],
        specificTab: 'coa',
        detailsButton: 'COA Details',
        caseNo: 'AUTOMATION-EMPLOYMENT',
    },
};

module.exports = { caseTypeProfiles };
