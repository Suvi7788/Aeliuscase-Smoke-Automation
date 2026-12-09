const { test, expect } = require("@playwright/test");
const { uniquePartyComment } = require("./utils/partySetup");
const { PartiesSection } = require("../pages/case/PartiesSection");
const partyData = require("../data/partyData.json");
const { Menu } = require("../pages/Menu");
const eventData = require("../data/eventData.json");
const { PartyForm } = require("../pages/components/PartyForm");
const { CaseOverviewPage } = require("../pages/CaseOverviewPage");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");
test.describe('Create Party', () => {

    const testCases = [
        { name: 'Medical Provider', type: partyData.medicalProvider },
        { name: 'Defense Attorney', type: partyData.defenseAttorney },
        { name: 'Insurance Carrier', type: partyData.insuranceCarrier },
        { name: 'Claims Administrator', type: partyData.claimsAdministrator },


    ];

    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });
    // Opens the automation case's Parties tab
    async function openParties(page) {
        const menu = new Menu(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(eventData.caseNo);
        await caseOverview.caseTabs.open('parties');
        return { partiesSection: new PartiesSection(page), partyForm: new PartyForm(page), caseOverview };
    }

    // Saves the open party form and asserts the API update succeeded
    async function saveParty(page, partyForm) {
        const saved = page.waitForResponse(r => ['PUT', 'POST'].includes(r.request().method())
            && /\/api\/CaseParties/i.test(new URL(r.url()).pathname));
        await partyForm.savePartyForm();
        const response = await saved;
        expect(response.ok(), `party save: HTTP ${response.status()}`).toBeTruthy();
    }

    // Parties this test created and has not deleted yet. If a test fails part-way, afterEach removes them
    // (only via the ownership-checked delete) so failed runs do not leave parties on the case.
    let ownParties = [];
    const createTracked = async (partiesSection, type, label) => {
        const comment = uniquePartyComment(label);
        ownParties.push({ type, comment });          // tracked before saving: a failure after the save is cleaned up too
        await partiesSection.createOwnParty(type, partyData.companyName, comment);
        return comment;
    };
    const retrack = (comment, updated) => ownParties.filter(p => p.comment === comment).forEach(p => { p.comment = updated; });
    const deleteTracked = async (partiesSection, type, comment) => {
        await partiesSection.deleteOwnParty(type, comment);
        ownParties = ownParties.filter(p => p.comment !== comment);
    };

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

    // Every test creates its own party (unique comment) and removes it at the end; parties added by
    // real users of the same type are never opened for editing or deleted.
    for (const tc of testCases) {
        test(`Create ${tc.name} Party`, async ({ page }) => {
            const { partiesSection, caseOverview } = await openParties(page);
            const comment = await createTracked(partiesSection, tc.type, `Create ${tc.name}`);
            await partiesSection.expectOwnPartyPersisted(tc.type, comment, caseOverview.caseTabs);
            await deleteTracked(partiesSection, tc.type, comment);
        })
    }

    test(`Add Medical Billing`, async ({ page }) => {
        const { partiesSection, partyForm } = await openParties(page);
        const comment = await createTracked(partiesSection, partyData.medicalProvider, 'Add Billing');
        await partiesSection.openOwnParty(partyData.medicalProvider, comment);
        // billing is managed from the party's view panel (in Edit mode, closing the panel asks to discard changes)
        await partyForm.addMedicalBilling();
        await partyForm.fillMedicalBillingForm('1000');
        await partyForm.saveMedicalBillingForm();
        await partiesSection.verifyMedicalBillAdded();
        await partyForm.expectMedicalBillCount(1);
        await partiesSection.closeSidePanel();
        await deleteTracked(partiesSection, partyData.medicalProvider, comment);
    })

    test(`Update Medical Billing`, async ({ page }) => {
        const { partiesSection, partyForm } = await openParties(page);
        const comment = await createTracked(partiesSection, partyData.medicalProvider, 'Update Billing');
        await partiesSection.openOwnParty(partyData.medicalProvider, comment);
        // billing is managed from the party's view panel (in Edit mode, closing the panel asks to discard changes)
        await partyForm.addMedicalBilling();
        await partyForm.fillMedicalBillingForm('1000');
        await partyForm.saveMedicalBillingForm();
        await partiesSection.verifyMedicalBillAdded();
        await partyForm.expectMedicalBillCount(1);
        await partyForm.navigateToEditMedicalBill();
        await partyForm.updateMedicalBillForm();
        await partyForm.saveMedicalBillingForm();
        await partiesSection.verifyMedicalBillUpdate();
        await partiesSection.closeSidePanel();
        await deleteTracked(partiesSection, partyData.medicalProvider, comment);
    })

    test(`Delete Medical Billing`, async ({ page }) => {
        const { partiesSection, partyForm } = await openParties(page);
        const comment = await createTracked(partiesSection, partyData.medicalProvider, 'Delete Billing');
        await partiesSection.openOwnParty(partyData.medicalProvider, comment);
        // billing is managed from the party's view panel (in Edit mode, closing the panel asks to discard changes)
        await partyForm.addMedicalBilling();
        await partyForm.fillMedicalBillingForm('1000');
        await partyForm.saveMedicalBillingForm();
        await partiesSection.verifyMedicalBillAdded();
        await partyForm.expectMedicalBillCount(1);
        await partyForm.deleteMedicalBill();
        await partiesSection.verifyMedicalBillDeletion();
        await partyForm.expectMedicalBillCount(0);
        await partiesSection.closeSidePanel();
        await deleteTracked(partiesSection, partyData.medicalProvider, comment);
    })

    for (const tc of testCases) {
        test(`Update ${tc.name} Party`, async ({ page }) => {
            const { partiesSection, partyForm, caseOverview } = await openParties(page);
            const comment = await createTracked(partiesSection, tc.type, `Update ${tc.name}`);
            const updated = uniquePartyComment(`Updated ${tc.name}`);
            await partiesSection.openOwnParty(tc.type, comment);
            await partyForm.navigateToEditParty();
            await partyForm.updatePartyForm(updated);
            await saveParty(page, partyForm);
            retrack(comment, updated);
            await partiesSection.verifyPartyUpdate();
            await partiesSection.expectOwnPartyPersisted(tc.type, updated, caseOverview.caseTabs);
            await deleteTracked(partiesSection, tc.type, updated);
        })
    }

    for (const tc of testCases) {
        test(`Delete ${tc.name} Party`, async ({ page }) => {
            const { partiesSection, caseOverview } = await openParties(page);
            const comment = await createTracked(partiesSection, tc.type, `Delete ${tc.name}`);
            await deleteTracked(partiesSection, tc.type, comment);
            // persisted: after a reload the party is gone
            await page.reload();
            await caseOverview.caseTabs.open('parties');
            await expect(partiesSection.openOwnParty(tc.type, comment, { retry: false })).rejects.toThrow(/No '.*' party with the test's comment/);
        })
    }

    test(`Update Employer Party From Parties Tab`, async ({ page }) => {
        const menu = new Menu(page);
        const partiesSection = new PartiesSection(page);
        const partyForm = new PartyForm(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(eventData.caseNo);
        await caseOverview.caseTabs.open('parties');
        await partiesSection.openCreatedParty('Employer (P)');
        await partyForm.navigateToEditParty();
        await partyForm.updatePartyForm(partyData.comments);
        await partyForm.savePartyForm();
        await partiesSection.verifyEmployerApplicantUpdate('Employer');
    })

    test(`Update Applicant Party From Parties Tab`, async ({ page }) => {
        const menu = new Menu(page);
        const partiesSection = new PartiesSection(page);
        const partyForm = new PartyForm(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(eventData.caseNo);
        await caseOverview.caseTabs.open('parties');
        await partiesSection.openCreatedParty('Applicant');
        await partyForm.navigateToEditParty();
        await partyForm.updateApplicantAddress(partyData.comments);
        await partyForm.savePartyForm();
        await partiesSection.verifyEmployerApplicantUpdate('Applicant');
    })

    // Prior treatment providers of the automation case's applicant. Each test adds its own provider (unique doctor
    // name) and acts only on it. The Applicant panel is 1350px wide: in the default 1280px viewport its left edge,
    // with the 'Add a new prior treatment providers' button, is off-screen (UI defect, reported separately), so these
    // tests use a 1920x1080 desktop viewport.
    test.describe('Prior Treatment Providers', () => {
        test.use({ viewport: { width: 1920, height: 1080 } });

        let ownDoctors = [];
        const uniqueDoctor = () => `${partyData.doctorName} ${new Date().toISOString().replace(/[-:.TZ]/g, '')}`;

        async function addOwnProvider(page) {
            const { partiesSection, partyForm, caseOverview } = await openParties(page);
            await partiesSection.openApplicant();
            const doctor = uniqueDoctor();
            ownDoctors.push(doctor);                  // tracked before saving: a failure after the save is cleaned up too
            await partyForm.openAddPriorTreatmentProviderForm();
            await partyForm.fillPriorTreatmentForm(partyData.companyName, doctor);
            await partyForm.savePriorTreatmentForm();
            return { partiesSection, partyForm, caseOverview, doctor };
        }

        async function reopenApplicant(page, partiesSection, caseOverview) {
            await page.reload();
            await caseOverview.caseTabs.open('parties');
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
            const { partiesSection, partyForm, caseOverview, doctor } = await addOwnProvider(page);
            // persisted: listed after a reload
            await reopenApplicant(page, partiesSection, caseOverview);
            await partyForm.openOwnPriorTreatment(doctor);
            await partyForm.closePriorTreatmentDialog();
            await partyForm.deleteOwnPriorTreatment(doctor);
            ownDoctors = ownDoctors.filter(d => d !== doctor);
        })

        test(`Update Prior Treatment Providers`, async ({ page }) => {
            const { partiesSection, partyForm, caseOverview, doctor } = await addOwnProvider(page);
            const comment = uniquePartyComment('Update Prior Treatment');
            await partyForm.updateOwnPriorTreatmentComment(doctor, comment);
            await expect(page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
            // persisted: the new comment is shown after a reload
            await reopenApplicant(page, partiesSection, caseOverview);
            await partyForm.expectOwnPriorTreatmentComment(doctor, comment);
            await partyForm.deleteOwnPriorTreatment(doctor);
            ownDoctors = ownDoctors.filter(d => d !== doctor);
        })

        test(`Delete Prior Treatment Providers`, async ({ page }) => {
            const { partiesSection, partyForm, caseOverview, doctor } = await addOwnProvider(page);
            await partyForm.deleteOwnPriorTreatment(doctor);
            ownDoctors = ownDoctors.filter(d => d !== doctor);
            await partiesSection.verifyPriorTreatmentDeletion();
            // persisted: gone after a reload
            await reopenApplicant(page, partiesSection, caseOverview);
            await expect(partyForm.openOwnPriorTreatment(doctor, { retry: false })).rejects.toThrow(/No prior treatment provider/);
        })
    })

    test(`Update Employer Party From Case Dashboard`, async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const partyForm = new PartyForm(page);
        await menu.searchForCase(eventData.caseNo);
        await caseDashboardSection.openCreatedParty('Employer (P)');
        await caseDashboardSection.navigateToEditParty();
        await partyForm.updatePartyForm(partyData.comments);
        await partyForm.savePartyForm();
        await caseDashboardSection.verifyEmployerApplicantUpdate('Employer');
    })

    test(`Update Applicant Party From Case Dashboard`, async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const partyForm = new PartyForm(page);
        await menu.searchForCase(eventData.caseNo);
        await caseDashboardSection.openCreatedParty('Applicant');
        await caseDashboardSection.navigateToEditParty();
        await partyForm.updateApplicantAddress(partyData.comments);
        await partyForm.savePartyForm();
        await caseDashboardSection.verifyEmployerApplicantUpdate('Applicant');
    })

})