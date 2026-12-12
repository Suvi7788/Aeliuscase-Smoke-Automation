const { test } = require('@playwright/test');
const { Menu } = require("../../../pages/Menu");
const { CaseTabs } = require("../../../pages/case/CaseTabs");
const { CaseNoteListPage } = require("../../../pages/CaseNoteListPage");
const { NoteForm } = require("../../../pages/components/NoteForm");

const caseData = require("../../../data/caseData.json");
const noteData = require("../../../data/noteData.json");
const { CaseDashboardSection } = require('../../../pages/case/CaseDashboardSection');


const settlementData = require("../../../data/settlementData.json");
const CaseSummarySection = require("../../../pages/case/CaseSummarySection");
const SettlementNotesSection = require("../../../pages/case/SettlementNotesSection");
const SettlementSection = require("../../../pages/case/SettlementSection");
const NegotiationSection = require("../../../pages/case/NegotiationSection");

const { uniqueNote, createOwnNote, noteTracker } = require("../../utils/noteSetup");

const ownNotes = noteTracker();

test.beforeEach(async ({ page }) => {
    ownNotes.attach(page);
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await ownNotes.cleanup(page);
});

test.describe('Delete Note', () => {
    test('Delete Note from Note List @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseTabs = new CaseTabs(page);
        const caseNoteListPage = new CaseNoteListPage(page);
        const noteForm = new NoteForm(page);
        await menu.searchForCase(caseData.caseNo);
        await caseTabs.open('notes');
        const noteText = await createOwnNote(page, () => caseNoteListPage.openNoteForm(), 'Delete Note List', caseNoteListPage.noteList);
        await caseNoteListPage.deleteNote(noteText);
        await caseNoteListPage.verifyDeleteNote(noteText);
    });

    test('Delete Note from Note Tile ', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        await menu.searchForCase(caseData.caseNo);
        const noteText = await createOwnNote(page, () => caseDashboardSection.openNoteForm(), 'Delete Note Tile', caseDashboardSection.noteList);
        await caseDashboardSection.deleteNote(noteText);
        await caseDashboardSection.verifyDeleteNote(noteText);
    });
    test.describe('Delete Settlement Note', () => {
    test('Delete Settlement Note @smoke', async ({ page }) => {
        const menu = new Menu(page);
        await menu.searchForCase(settlementData.caseNo);
        const caseSummarySection = new CaseSummarySection(page);
        await caseSummarySection.hoverOverInjuryDetails();
        const settlementSection = new SettlementSection(page);
        await settlementSection.openSettlementPanel();
        await settlementSection.openSettlementNotes();
        const settlementNotesSection = new SettlementNotesSection(page);
        const noteText = await createOwnNote(page, () => settlementNotesSection.openAddNewSettlementNote(), 'Delete Settlement Note');
        await settlementNotesSection.noteList.delete(noteText);
        await settlementNotesSection.verifyDeleteSettlementNoteSuccessMessage();
    })
    test('Delete Negotiation Note @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseSummarySection = new CaseSummarySection(page);
        const settlementSection = new SettlementSection(page);
        const negotiationSection = new NegotiationSection(page);
        await menu.searchForCase(settlementData.caseNo);
        await caseSummarySection.hoverOverInjuryDetails();
        await settlementSection.openSettlementPanel();
        await settlementSection.openNegotiations();
        const noteText = await createOwnNote(page, () => negotiationSection.openAddNewNegotiationNote(), 'Delete Negotiation Note');
        await negotiationSection.noteList.delete(noteText);
        const caseDashboardSection = new CaseDashboardSection(page);
        await caseDashboardSection.verifyNegotiationNoteDeleted();
    })

})
});