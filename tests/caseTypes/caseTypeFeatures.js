const { test, expect } = require('@playwright/test');
const { Menu } = require('../../pages/Menu');
const { FirmDashboardPage } = require('../../pages/FirmDashboardPage');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { PartiesSection } = require('../../pages/case/PartiesSection');
const { PartyForm } = require('../../pages/components/PartyForm');
const { NewCaseWizard } = require('../../pages/components/NewCaseWizard');
const { DefendantCard } = require('../../pages/case/DefendantCard');
const CaseEdit = require('../../pages/case/CaseEdit');
const CaseSummarySection = require('../../pages/case/CaseSummarySection');
const CaseTypeSettlementSection = require('../../pages/case/CaseTypeSettlementSection');
const caseTypeData = require('../../data/caseTypeData.json');
const medIndexData = require('../../data/medIndexData.json');
const { partyTracker, ownPartyLifecycle } = require('../utils/partyLifecycle');
const { uniqueRequestor, setupOwnProvider, medIndexTracker } = require('../utils/medIndexSetup');
const { settlementTracker } = require('../utils/settlementSetup');
const { uniqueCaseParty, uniqueDetailsText, uniqueDefendant, uniqueCaseNote, uniqueSettlement, caseTracker, dedicatedCaseNo } = require('../utils/caseTypeSetup');

/**
 * Case features of Personal Injury / Civil / Employment Law cases beyond the common smoke (caseTypeSmoke.js):
 * Defendant, Edit Case, Medical Provider, Med Index and Settlement. Availability verified in UAT on 2026-12-11: all
 * five exist, with the same screens, on all three types (see config/caseTypeProfiles.js). Defined ONCE and registered
 * per case type profile by tests/caseTypes/<type>.spec.js; titles start with '[<tag>]'.
 *
 * Data: the Defendant test creates its own case (only a new case has an empty Defendant card; the case is
 * soft-deleted afterwards). The other tests work on the type's dedicated automation case with their own unique
 * records, removed again by the UI step that tests it or by the trackers; Edit Case restores the Case Note it changed.
 */
function defineCaseTypeFeatures(profile) {
    const caseNo = profile.caseNo;
    const T = (title) => `[${profile.tag}] ${title}`;
    const primaryParty = 'Plaintiff';

    const ownCases = caseTracker();
    const ownParties = partyTracker();
    const ownExams = medIndexTracker({ caseNo, primaryParty });
    const ownSettlements = settlementTracker({ caseNo, createSection: (page) => new CaseTypeSettlementSection(page, profile) });

    const openParties = async (page) => {
        const caseTabs = new CaseTabs(page);
        const partiesSection = new PartiesSection(page, { primaryParty });
        await new Menu(page).searchForCase(caseNo);
        await partiesSection.openTab(caseTabs);
        return { partiesSection, partyForm: new PartyForm(page), caseTabs };
    };

    test.describe(T(`${profile.label} case features`), () => {
        // the settlement panel (like the WCAB one) is wider than 1280px
        test.use({ viewport: { width: 1920, height: 1080 } });

        test.beforeEach(async ({ page }) => {
            dedicatedCaseNo(profile);
            ownCases.attach(page);
            await page.goto('/dashboard');
        });

        test.afterEach(async ({ page }) => {
            await ownSettlements.cleanup(page);
            await ownExams.cleanup(page);
            await ownParties.cleanup(page, openParties);
            await ownCases.cleanup(page);
        });

        // ---- Defendant ----------------------------------------------------------------------------------------

        test(T('Add Defendant To The Empty Defendant Card @smoke'), async ({ page }) => {
            test.setTimeout(240000);
            const caseTabs = new CaseTabs(page);
            const parties = new PartiesSection(page, { primaryParty });
            const defendant = new DefendantCard(page);
            const values = uniqueDefendant(profile);
            const plaintiff = uniqueCaseParty(profile);
            let emptyDefendantId;

            await test.step('Create a new case (it has an empty Defendant card)', async () => {
                await new FirmDashboardPage(page).openCaseForm();
                const wizard = new NewCaseWizard(page, profile);
                await wizard.createCase({ ...plaintiff, detailsText: uniqueDetailsText(profile, 'Defendant') });
                await wizard.verifyCreatedCase(plaintiff.firstName, plaintiff.lastName);
                // Personal Injury adds an empty Defendant party with the case; Civil / Employment Law add none
                await parties.openTab(caseTabs);
                const defendants = parties.list.filter(p => p.partyTypeName === 'Defendant');
                expect(defendants.map(d => [d.firstName, d.lastName]), 'Defendant party records of the new case')
                    .toEqual(profile.emptyDefendantParty ? [[null, null]] : []);
                emptyDefendantId = defendants[0]?.id;
                await caseTabs.open('dashboard');
                await defendant.expectEmpty();
            });

            let saved;
            await test.step('Fill the Defendant card', async () => {
                saved = await defendant.save(values);
                expect(saved.firstName).toBe(values.firstName);
                expect(saved.lastName).toBe(values.lastName);
                await expect(defendant.card).toContainText(`${values.firstName} ${values.lastName}`);
            });

            await test.step('The Defendant persists after a reload, without a duplicate', async () => {
                await page.reload();
                await defendant.expectDefendant(values);
                await parties.reloadTab(caseTabs);
                const defendants = parties.list.filter(p => p.partyTypeName === 'Defendant');
                // exactly one Defendant: the empty one filled in (not a second one added), or the one the save created
                expect(defendants.map(d => [d.firstName, d.lastName, d.comments]), 'the case has exactly the one Defendant')
                    .toEqual([[values.firstName, values.lastName, values.comment]]);
                expect(defendants[0].id, 'the listed Defendant is not the one saved').toBe(emptyDefendantId ?? saved.id);
            });
        });

        // ---- Edit Case ----------------------------------------------------------------------------------------

        test(T('Edit Case: Case Note persists after reload @smoke'), async ({ page }) => {
            const summary = new CaseSummarySection(page);
            const caseEdit = new CaseEdit(page);
            const note = uniqueCaseNote(profile, 'Edit Case');
            await new Menu(page).searchForCase(caseNo);
            await summary.openCaseEdit();
            await caseEdit.expectOpen();
            const original = await caseEdit.caseNote.inputValue();
            let changed = false;
            try {
                await caseEdit.setCaseNote(note);
                const saved = await caseEdit.saveCaseEdit();
                changed = true;
                expect(saved.note).toBe(note);
                await caseEdit.verifyCaseEditSuccess();
                // persistence: the reloaded case record and the reopened form carry the note
                caseEdit.caseRecord = null;
                await page.reload();
                await summary.openCaseEdit();
                await caseEdit.expectOpen();
                expect(caseEdit.caseRecord.note).toBe(note);
                await expect(caseEdit.caseNote).toHaveValue(note);
            } finally {
                // the dedicated case keeps its previous Case Note
                if (changed) {
                    if (!await caseEdit.form.isVisible()) {
                        await page.reload();
                        await summary.openCaseEdit();
                        await caseEdit.expectOpen();
                    }
                    await caseEdit.setCaseNote(original);
                    await caseEdit.saveCaseEdit();
                }
            }
        });

        // ---- Medical Provider ---------------------------------------------------------------------------------

        test(T(`${caseTypeData.medicalProviderType} Party Lifecycle: create, view, update, delete @smoke`), async ({ page }) => {
            test.setTimeout(240000);
            const parties = await openParties(page);
            await ownPartyLifecycle(page, parties, caseTypeData.medicalProviderType, ownParties, { partyOption: caseTypeData.medicalProviderOption });
        });

        // ---- Med Index ----------------------------------------------------------------------------------------

        test(T('Add, Update And Delete Med Index Exam @smoke'), async ({ page }) => {
            test.setTimeout(240000);
            const { medIndex, caseTabs, provider } = await setupOwnProvider(page, `${profile.tag} Exam`, ownExams,
                { caseNo, primaryParty, partyOption: caseTypeData.medicalProviderOption });
            const requestor = uniqueRequestor(profile.tag);
            ownExams.trackExam(requestor);
            await medIndex.createOwnExam(provider.company, requestor, { requiredChoices: profile.medIndexRequiredChoices });
            await medIndex.reopen(caseTabs);
            await expect(medIndex.row(requestor)).toHaveCount(1);
            await expect(medIndex.row(requestor)).toContainText(provider.company);
            await medIndex.updateOwnExamStatus(requestor, medIndexData.updatedStatus);
            await medIndex.reopen(caseTabs);
            await expect(medIndex.row(requestor)).toContainText(medIndexData.updatedStatus);
            await medIndex.deleteOwnExam(requestor);
            ownExams.untrackExam(requestor);
            await medIndex.reopen(caseTabs);
            await expect(medIndex.row(requestor)).toHaveCount(0);
        });

        // ---- Settlement ---------------------------------------------------------------------------------------

        test(T('Settlement: add, validate, update and delete @smoke'), async ({ page }) => {
            test.setTimeout(240000);
            const settlement = new CaseTypeSettlementSection(page, profile);
            const values = uniqueSettlement(profile, 'Add');
            const updatedComment = uniqueSettlement(profile, 'Updated').comment;
            let own;

            await test.step('Fee description longer than 20 characters is rejected', async () => {
                await settlement.open(caseNo);
                await settlement.startNew();
                await settlement.expectFeeDescriptionMaxLength(caseTypeData.settlementFeeDescriptionTooLong);
            });

            await test.step('Add settlement', async () => {
                own = await settlement.createOwnSettlement(values);
                ownSettlements.trackSettlement(own);
                await settlement.expectOwnSettlement(own, values);
            });

            await test.step('Update settlement comment', async () => {
                await settlement.updateOwnComment(own, updatedComment);
                await settlement.expectComment(own, updatedComment);
            });

            await test.step('Delete settlement', async () => {
                await settlement.deleteOwnSettlement(own);
                ownSettlements.untrackSettlement(own);
                await settlement.expectNoSettlement(own);
            });
        });
    });
}

module.exports = { defineCaseTypeFeatures };
