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
// - emptyDefendantParty: a new case already holds an empty Defendant party record behind its empty Defendant card
//   (Personal Injury); otherwise the card has no record until it is first saved (Civil, Employment Law).
// - medIndexRequiredChoices: required Yes/No questions of a new Med Index exam (Personal Injury: Lien, Covered by
//   Insurance, Received Bill, Received Records; Civil and Employment Law: none, as on WCAB).
//
// Case features verified in UAT on 2026-12-11, available on all three types with the same screens apart from the
// two entries above (tests/caseTypes/caseTypeFeatures.js):
// - Defendant: every new case has an empty 'Defendant (P)' dashboard card; saving its panel (PUT /api/CaseDefendent)
//   fills in the case's one Defendant.
// - Edit Case: the 'Case Details' sidebar (PUT /api/CaseFile); Case Note on every type, no ADJ Number field.
// - Medical Provider: party form with Doctor; 'Party Options' required (as for every new party on these types).
// - Med Index: same tab and exam form as WCAB (needs a Medical Provider party), plus medIndexRequiredChoices.
// - Settlement: hover the detailsButton -> $ icon (one per case, not per injury) -> 'Settlement Details' (legal fees,
//   comments; fee description max 20 characters); one settlement per case.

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
        emptyDefendantParty: true,
        medIndexRequiredChoices: { count: 4, answer: 'No' },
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
        emptyDefendantParty: false,
        medIndexRequiredChoices: null,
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
        emptyDefendantParty: false,
        medIndexRequiredChoices: null,
    },
};

module.exports = { caseTypeProfiles };
