const { test, expect } = require("@playwright/test");
const { uniqueParty, uniquePartyComment } = require("./utils/partySetup");
const { PartiesSection } = require("../pages/case/PartiesSection");
const partyData = require("../data/partyData.json");
const caseData = require("../data/caseData.json");
const { Menu } = require("../pages/Menu");
const { PartyForm } = require("../pages/components/PartyForm");
const { CaseOverviewPage } = require("../pages/CaseOverviewPage");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");

/**
 * Party Lifecycle on the automation case.
 *
 * - Added parties: every test adds its OWN party (unique comment, unique labelled automation company and, for a Medical
 *   Provider, a unique doctor - see uniqueParty) and acts only on it: it is located by its comment in the app's party
 *   list (which gives its id and card), its card must show the comment before it is changed, and deletes must target
 *   its id. Every new case party is also copied into the firm Rolodex (no delete there), so a run adds one labelled
 *   'Test Automation Party Company <stamp>' Rolodex entry per party: the lifecycle tests therefore use ONE party per
 *   party type for create -> view -> update -> delete instead of a separate party per action.
 * - Applicant / Employer (P): one per case; the tests change one field of the automation case's own record to a unique
 *   value, verify it after a reload and restore the original value.
 */
// One lifecycle test covers what were three separate tests (each 100s), with three reloads of the case on UAT
const LIFECYCLE_TIMEOUT = 240000;
const lifecycleTypes = [partyData.medicalProvider, partyData.defenseAttorney, partyData.insuranceCarrier, partyData.claimsAdministrator];

test.describe('Party Lifecycle', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });

    // Opens the automation case's Parties tab (the section is created first: it keeps the party list the case loads)
    async function openParties(page) {
        const partiesSection = new PartiesSection(page);
        const caseOverview = new CaseOverviewPage(page);
        await new Menu(page).searchForCase(caseData.caseNo);
        await partiesSection.openTab(caseOverview.caseTabs);
        return { partiesSection, partyForm: new PartyForm(page), caseTabs: caseOverview.caseTabs };
    }

    // Parties this test created and has not deleted yet; afterEach removes them (ownership-checked delete only)
    let ownParties = [];
    const track = (type, comment) => ownParties.push({ type, comment });
    const retrack = (comment, updated) => ownParties.filter(p => p.comment === comment).forEach(p => { p.comment = updated; });
    const untrack = (comment) => { ownParties = ownParties.filter(p => p.comment !== comment); };

    test.afterEach(async ({ page }) => {
        const leftovers = ownParties;
        ownParties = [];
        if (!leftovers.length) return;
        await page.goto('/dashboard');
        const { partiesSection } = await openParties(page);
        for (const party of leftovers) {
            // the test has already failed with its own error; a failed cleanup is reported, not thrown
            await partiesSection.deleteOwnParty(party.type, party.comment)
                .catch(e => console.warn(`Cleanup: could not delete own party '${party.comment}': ${e.message.split('\n')[0]}`));
        }
    });

    for (const type of lifecycleTypes) {
        test(`${type} Party Lifecycle: create, view, update, delete`, async ({ page }) => {
            test.setTimeout(LIFECYCLE_TIMEOUT);
            const { partiesSection, partyForm, caseTabs } = await openParties(page);
            const own = uniqueParty(type);
            const updated = uniquePartyComment(`Updated ${type}`);
            let party;

            await test.step(`Create ${type} Party`, async () => {
                track(type, own.comment);                 // tracked before saving: a failure after the save is cleaned up too
                party = await partiesSection.createOwnParty(type, own);
            });

            await test.step(`View ${type} Party (persisted after reload)`, async () => {
                await partiesSection.expectOwnPartyPersisted(type, own.comment, caseTabs,
                    { id: party.id, partyTypeName: type, company: own.company, comments: own.comment });
            });

            await test.step(`Update ${type} Party`, async () => {
                await partiesSection.openOwnParty(type, own.comment);
                await partyForm.navigateToEditParty();
                await partyForm.updatePartyForm(updated);
                const saved = page.waitForResponse(r => r.request().method() === 'PUT' && /\/api\/CaseParties(\/\d+)?$/i.test(new URL(r.url()).pathname));
                await partyForm.savePartyForm();
                const response = await saved;
                const sent = response.request().postDataJSON();
                expect(sent.id, 'the update was not sent for the test-owned party').toBe(party.id);
                const body = await response.json();
                expect(response.ok() && body.succeeded, `party update failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
                expect(body.data.comments).toBe(updated);
                retrack(own.comment, updated);
                await partiesSection.verifyPartyUpdate();
                await partiesSection.closeSidePanel();
                await partiesSection.expectOwnPartyPersisted(type, updated, caseTabs, { id: party.id, company: own.company, comments: updated });
            });

            await test.step(`Delete ${type} Party`, async () => {
                const id = await partiesSection.deleteOwnParty(type, updated);
                untrack(updated);
                expect(id).toBe(party.id);
                await partiesSection.expectOwnPartyGone(type, id, caseTabs);
            });
        });
    }

    test(`Medical Billing Lifecycle: add, update, delete`, async ({ page }) => {
        test.setTimeout(LIFECYCLE_TIMEOUT);
        const { partiesSection, partyForm, caseTabs } = await openParties(page);
        const type = partyData.medicalProvider;
        const own = uniqueParty('Medical Billing');
        track(type, own.comment);
        await partiesSection.createOwnParty(type, own);
        const reopen = async () => {
            await partiesSection.reloadTab(caseTabs);
            await partiesSection.openOwnParty(type, own.comment);
        };

        await test.step('Add Medical Billing', async () => {
            // billing is managed from the party's view panel (in Edit mode, closing the panel asks to discard changes)
            await partiesSection.openOwnParty(type, own.comment);
            await partyForm.addMedicalBilling();
            await partyForm.fillMedicalBillingForm(partyData.billedAmount);
            const { sent } = await partyForm.saveMedicalBillingForm();
            expect(Number(sent.billed)).toBe(Number(partyData.billedAmount));
            await partiesSection.verifyMedicalBillAdded();
            await partyForm.expectMedicalBillCount(1);
            await partiesSection.closeSidePanel();
            await reopen();
            await partyForm.expectMedicalBillCount(1);
            expect(await partyForm.medicalBillAmount()).toBe(Number(partyData.billedAmount));
        });

        await test.step('Update Medical Billing', async () => {
            await partyForm.navigateToEditMedicalBill();
            await partyForm.setMedicalBillAmount(partyData.updatedBilledAmount);
            const { sent } = await partyForm.saveMedicalBillingForm();
            expect(Number(sent.billed)).toBe(Number(partyData.updatedBilledAmount));
            await partiesSection.verifyMedicalBillUpdate();
            await partiesSection.closeSidePanel();
            await reopen();
            await partyForm.expectMedicalBillCount(1);
            expect(await partyForm.medicalBillAmount()).toBe(Number(partyData.updatedBilledAmount));
        });

        await test.step('Delete Medical Billing', async () => {
            await partyForm.deleteMedicalBill();
            await partiesSection.verifyMedicalBillDeletion();
            await partyForm.expectMedicalBillCount(0);
            await partiesSection.closeSidePanel();
            await reopen();
            await partyForm.expectMedicalBillCount(0);
            await partiesSection.closeSidePanel();
        });

        await partiesSection.deleteOwnParty(type, own.comment);
        untrack(own.comment);
    });

    // Applicant / Employer (P) of the automation case: unique value -> verify after reload -> restore the original
    const primaryUpdates = [
        { kind: 'Employer', label: 'Employer Party', value: () => uniquePartyComment('Employer') },
        { kind: 'Applicant', label: 'Applicant Party', value: () => `${partyData.applicantStreetPrefix} ${Date.now()}` },
    ];

    for (const { kind, label, value } of primaryUpdates) {
        test(`Update ${label} From Parties Tab`, async ({ page }) => {
            const { partiesSection, caseTabs } = await openParties(page);
            await partiesSection.openPrimaryParty(kind);
            const original = await partiesSection.primaryValue(kind);
            const newValue = value();
            try {
                await partiesSection.updatePrimaryParty(kind, newValue);
                await partiesSection.closePrimaryPanel(kind);
                await partiesSection.expectPrimaryValue(kind, newValue, caseTabs);
            } finally {
                await restorePrimary(partiesSection, caseTabs, kind, newValue, original);
            }
        });

        test(`Update ${label} From Case Dashboard`, async ({ page }) => {
            const partiesSection = new PartiesSection(page);
            const caseOverview = new CaseOverviewPage(page);
            const dashboard = new CaseDashboardSection(page);
            await new Menu(page).searchForCase(caseData.caseNo);
            await dashboard.openCreatedParty(kind === 'Employer' ? 'Employer (P)' : 'Applicant');
            await expect(partiesSection.primaryPanel(kind)).toBeVisible();
            const original = await partiesSection.primaryValue(kind);
            const newValue = value();
            try {
                await partiesSection.updatePrimaryParty(kind, newValue);
                await partiesSection.closePrimaryPanel(kind);
                await partiesSection.openTab(caseOverview.caseTabs);
                await partiesSection.expectPrimaryValue(kind, newValue, caseOverview.caseTabs);
            } finally {
                await restorePrimary(partiesSection, caseOverview.caseTabs, kind, newValue, original);
            }
        });
    }

    // Puts the original value back (only if the test's own value is the one stored) and verifies it
    async function restorePrimary(partiesSection, caseTabs, kind, ownValue, original) {
        await partiesSection.reloadTab(caseTabs);
        await partiesSection.openPrimaryParty(kind);
        if (await partiesSection.primaryValue(kind) === ownValue) await partiesSection.updatePrimaryParty(kind, original);
        await partiesSection.closePrimaryPanel(kind);
        await partiesSection.expectPrimaryValue(kind, original, caseTabs);
    }

    // Prior treatment providers of the automation case's applicant. Each test adds its own provider (unique doctor
    // name) and acts only on it. The Applicant panel is 1350px wide: in the default 1280px viewport its left edge,
    // with the 'Add a new prior treatment providers' button, is off-screen (UI defect, reported separately), so these
    // tests use a 1920x1080 desktop viewport.
    test.describe('Prior Treatment Providers', () => {
        test.use({ viewport: { width: 1920, height: 1080 } });

        let ownDoctors = [];
        const uniqueDoctor = () => uniqueParty('Prior Treatment').doctor;

        async function addOwnProvider(page) {
            const { partiesSection, partyForm, caseTabs } = await openParties(page);
            await partiesSection.openApplicant();
            const doctor = uniqueDoctor();
            ownDoctors.push(doctor);                  // tracked before saving: a failure after the save is cleaned up too
            await partyForm.openAddPriorTreatmentProviderForm();
            await partyForm.fillPriorTreatmentForm(partyData.companyName, doctor);
            await partyForm.savePriorTreatmentForm();
            return { partiesSection, partyForm, caseTabs, doctor };
        }

        async function reopenApplicant(partiesSection, caseTabs) {
            await partiesSection.reloadTab(caseTabs);
            await partiesSection.openApplicant();
        }

        test.afterEach(async ({ page }) => {
            const leftovers = ownDoctors;
            ownDoctors = [];
            if (!leftovers.length) return;
            await page.goto('/dashboard');
            const { partiesSection, partyForm } = await openParties(page);
            await partiesSection.openApplicant();
            for (const doctor of leftovers) {
                // the test has already failed with its own error; a failed cleanup is reported, not thrown
                await partyForm.deleteOwnPriorTreatment(doctor)
                    .catch(e => console.warn(`Cleanup: could not delete own prior treatment provider '${doctor}': ${e.message.split('\n')[0]}`));
            }
        });

        test(`Add Prior Treatment Providers`, async ({ page }) => {
            const { partiesSection, partyForm, caseTabs, doctor } = await addOwnProvider(page);
            // persisted: listed after a reload
            await reopenApplicant(partiesSection, caseTabs);
            await partyForm.openOwnPriorTreatment(doctor);
            await partyForm.closePriorTreatmentDialog();
            await partyForm.deleteOwnPriorTreatment(doctor);
            ownDoctors = ownDoctors.filter(d => d !== doctor);
        })

        test(`Update Prior Treatment Providers`, async ({ page }) => {
            const { partiesSection, partyForm, caseTabs, doctor } = await addOwnProvider(page);
            const comment = uniquePartyComment('Update Prior Treatment');
            await partyForm.updateOwnPriorTreatmentComment(doctor, comment);
            await expect(page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
            // persisted: the new comment is shown after a reload
            await reopenApplicant(partiesSection, caseTabs);
            await partyForm.expectOwnPriorTreatmentComment(doctor, comment);
            await partyForm.deleteOwnPriorTreatment(doctor);
            ownDoctors = ownDoctors.filter(d => d !== doctor);
        })

        test(`Delete Prior Treatment Providers`, async ({ page }) => {
            const { partiesSection, partyForm, caseTabs, doctor } = await addOwnProvider(page);
            await partyForm.deleteOwnPriorTreatment(doctor);
            ownDoctors = ownDoctors.filter(d => d !== doctor);
            await partiesSection.verifyPriorTreatmentDeletion();
            // persisted: gone after a reload
            await reopenApplicant(partiesSection, caseTabs);
            await expect(partyForm.openOwnPriorTreatment(doctor, { retry: false })).rejects.toThrow(/No prior treatment provider/);
        })
    })
})
