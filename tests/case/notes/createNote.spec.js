const { test } = require("@playwright/test");
const noteData = require("../../../data/noteData.json");
const { Menu } = require("../../../pages/Menu");
const { NoteForm } = require("../../../pages/components/NoteForm");
const { CaseDashboardSection } = require("../../../pages/case/CaseDashboardSection");
const { CaseOverviewPage } = require("../../../pages/CaseOverviewPage");
const { CaseNoteListPage } = require("../../../pages/CaseNoteListPage");
const { caseListOptions } = require("../../../config/caseListOptions");
const { PartiesSection } = require("../../../pages/case/PartiesSection");
const { CasePage } = require("../../../pages/CasePage");
const { CaseActivitySection } = require("../../../pages/case/CaseActivitySection");
const SettlementSection = require("../../../pages/case/SettlementSection");
const SettlementNotesSection = require("../../../pages/case/SettlementNotesSection");
const settlementData = require("../../../data/settlementData.json");
const CaseSummarySection = require("../../../pages/case/CaseSummarySection");
const NegotiationSection = require("../../../pages/case/NegotiationSection");
const { noteTracker } = require("../../utils/noteSetup");

// Every note a test saves here is removed afterwards (by the id its own save returned)
const ownNotes = noteTracker();

test.beforeEach(async ({ page }) => {
    ownNotes.attach(page);
});

test.afterEach(async ({ page }) => {
    await ownNotes.cleanup(page);
});


// Clearly identifiable, unique note text per run/entry point (created on the automation case only)
const uniqueNote = (entryPoint) => `${noteData.Description} [${entryPoint}] ${new Date().toISOString()}`;

test.describe('Create Note', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });

    test('Create Note From Case Dashboard', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const menu = new Menu(page);
        await menu.searchForCase(noteData.caseNo);
        await caseDashboardSection.openNoteForm();
        const noteText = uniqueNote('Case Dashboard');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await caseDashboardSection.verifyRecordCreation();
        // The Notes tile renders only part of its notes: find this one via the tile's server-side search
        await caseDashboardSection.noteList.expectListed(noteText);
    })

    test('Create Note From Case Note List @smoke', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const caseNoteListPage = new CaseNoteListPage(page);
        const menu = new Menu(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(noteData.caseNo);
        await caseOverview.caseTabs.open('notes');
        await caseNoteListPage.openNoteForm();
        const noteText = uniqueNote('Case Note List');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await caseNoteListPage.verifyRecordCreation();
        // The Notes tab renders only part of its notes: find this one via the list's server-side search
        await caseNoteListPage.noteList.expectListed(noteText);
    })

    test('Create Quick Note From Case Dashboard', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const menu = new Menu(page);
        await menu.searchForCase(noteData.caseNo);
        await caseDashboardSection.openQuickNoteForm();
        const noteText = uniqueNote('Quick Note');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await caseDashboardSection.verifyRecordCreation();
        // The Notes tile renders only part of its notes: find this one via the tile's server-side search
        await caseDashboardSection.noteList.expectListed(noteText);
    })

    test('Create Party Note From Case Dashboard', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const menu = new Menu(page);
        await menu.searchForCase(noteData.caseNo);
        await caseDashboardSection.openPartyNoteForm();
        const noteText = uniqueNote('Party Note Dashboard');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await caseDashboardSection.verifyRecordCreation();
        // The Notes tile renders only part of its notes: find this one via the tile's server-side search
        await caseDashboardSection.noteList.expectListed(noteText);
    })

    test('Create Note From Case List', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const casePage = new CasePage(page);
        const menu = new Menu(page);
        await menu.navigate("case", "recentCases");
        // Target the automation case explicitly (previously used whichever case was listed first)
        await casePage.openCaseListOptionFor(noteData.caseNo, caseListOptions.composeNote);
        const noteText = uniqueNote('Case List');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await casePage.verifyRecordCreation();
    })

    test('Create Party Note From Party Tab', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const menu = new Menu(page);
        const partiesSection = new PartiesSection(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(noteData.caseNo);
        await partiesSection.openPartyNoteForm();
        const noteText = uniqueNote('Party Tab');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await partiesSection.verifyNoteCreation();
    })

    test('Create Note From Case Activity', async ({ page }) => {
        const noteForm = new NoteForm(page);
        const caseActivitySection = new CaseActivitySection(page);
        const menu = new Menu(page);
        await menu.searchForCase(noteData.caseNo);
        const caseOverview = new CaseOverviewPage(page);
        await caseOverview.caseTabs.open('activity');
        await caseActivitySection.openAddNoteForm();
        const noteText = uniqueNote('Case Activity');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        // Activity tab lists audit entries, not note bodies: rely on API status + panel closed + toast
        await caseActivitySection.verifyRecordCreation();
    })

    test('Add Settlement Note @smoke', async ({ page }) => {
        const menu = new Menu(page);
        await menu.searchForCase(noteData.caseNo);
        const caseSummarySection = new CaseSummarySection(page);
        await caseSummarySection.hoverOverInjuryDetails();
        const settlementSection = new SettlementSection(page);
        await settlementSection.openSettlementPanel();
        await settlementSection.openSettlementNotes();
        const settlementNotesSection = new SettlementNotesSection(page);
        await settlementNotesSection.openAddNewSettlementNote();
        const noteForm = new NoteForm(page);
        const noteText = uniqueNote('Settlement Note');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await noteForm.verifyNoteListed(noteText);
    })

    test('Add Negotiation Note @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseSummarySection = new CaseSummarySection(page);
        const settlementSection = new SettlementSection(page);
        const negotiationSection = new NegotiationSection(page);
        await menu.searchForCase(settlementData.caseNo);
        await caseSummarySection.hoverOverInjuryDetails();
        await settlementSection.openSettlementPanel();
        await settlementSection.openNegotiations();
        await negotiationSection.openAddNewNegotiationNote();
        const noteForm = new NoteForm(page);
        const noteText = uniqueNote('Negotiation Note');
        await noteForm.fillNoteForm(noteText);
        await noteForm.saveNewNote();
        await noteForm.verifyNoteListed(noteText);
    })

})