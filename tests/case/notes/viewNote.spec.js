const { test } = require('@playwright/test');
const { Menu } = require("../../../pages/Menu");
const { CaseTabs } = require("../../../pages/case/CaseTabs");
const { CaseNoteListPage } = require("../../../pages/CaseNoteListPage");
const { NoteForm } = require("../../../pages/components/NoteForm");
const { CaseDashboardSection } = require('../../../pages/case/CaseDashboardSection');
const SettlementSection = require("../../../pages/case/SettlementSection");
const SettlementNotesSection = require("../../../pages/case/SettlementNotesSection");
const CaseSummarySection = require("../../../pages/case/CaseSummarySection");
const NegotiationSection = require("../../../pages/case/NegotiationSection");
const settlementData = require("../../../data/settlementData.json");
const caseData = require("../../../data/caseData.json");
const { uniqueNote, createOwnNote, noteTracker } = require("../../utils/noteSetup");

const ownNotes = noteTracker();

test.beforeEach(async ({ page }) => {
    ownNotes.attach(page);
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await ownNotes.cleanup(page);
});

test.describe('View Note', () => {
    test('View Note @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseTabs = new CaseTabs(page);
        const caseNoteListPage = new CaseNoteListPage(page);
        const noteForm = new NoteForm(page);
        await menu.searchForCase(caseData.caseNo);
        await caseTabs.open('notes');
        const noteText = await createOwnNote(page, () => caseNoteListPage.openNoteForm(), 'View Note List', caseNoteListPage.noteList);
        await caseNoteListPage.viewNote(noteText);
        await noteForm.verifyNoteView(noteText);
    });

    test('View Note from Note Tile ', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const noteForm = new NoteForm(page);
        await menu.searchForCase(caseData.caseNo);
        const noteText = await createOwnNote(page, () => caseDashboardSection.openNoteForm(), 'View Note Tile', caseDashboardSection.noteList);
        await caseDashboardSection.viewNote(noteText);
        await noteForm.verifyNoteView(noteText);
    });
    
    test('View Settlement Note @smoke', async ({ page }) => {
        test.setTimeout(60000);
        const menu = new Menu(page);
        await menu.searchForCase(settlementData.caseNo);
        const caseSummarySection = new CaseSummarySection(page);
        await caseSummarySection.hoverOverInjuryDetails();
        const settlementSection = new SettlementSection(page);
        await settlementSection.openSettlementPanel();
        await settlementSection.openSettlementNotes();
        const settlementNotesSection = new SettlementNotesSection(page);
        const noteText = await createOwnNote(page, () => settlementNotesSection.openAddNewSettlementNote(), 'View Settlement Note');
        await settlementNotesSection.noteList.view(noteText);
        await new NoteForm(page).verifyNoteView(noteText);
    })

    test('View Negotiation Note @smoke', async ({ page }) => {
        test.setTimeout(60000);
        const menu = new Menu(page);
        await menu.searchForCase(settlementData.caseNo);
        const caseSummarySection = new CaseSummarySection(page);
        await caseSummarySection.hoverOverInjuryDetails();
        const settlementSection = new SettlementSection(page);
        await settlementSection.openSettlementPanel();
        await settlementSection.openNegotiations();
        const negotiationSection = new NegotiationSection(page);
        const noteText = await createOwnNote(page, () => negotiationSection.openAddNewNegotiationNote(), 'View Negotiation Note');
        await negotiationSection.noteList.view(noteText);
        await new NoteForm(page).verifyNoteView(noteText);
    })

});