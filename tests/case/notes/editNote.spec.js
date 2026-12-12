const { test } = require('@playwright/test');
const { Menu } = require("../../../pages/Menu");
const { CaseTabs } = require("../../../pages/case/CaseTabs");
const { CaseNoteListPage } = require("../../../pages/CaseNoteListPage");
const { NoteForm } = require("../../../pages/components/NoteForm");
const { CaseDashboardSection } = require('../../../pages/case/CaseDashboardSection');

const caseData = require("../../../data/caseData.json");
const noteData = require("../../../data/noteData.json");

const SettlementSection = require("../../../pages/case/SettlementSection");
const settlementData = require("../../../data/settlementData.json");
const CaseSummarySection = require("../../../pages/case/CaseSummarySection");
const SettlementNotesSection = require("../../../pages/case/SettlementNotesSection");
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

test.describe('Edit Note', () => {
    test('Edit Note from Note List @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseTabs = new CaseTabs(page);
        const caseNoteListPage = new CaseNoteListPage(page);
        const noteForm = new NoteForm(page);
        await menu.searchForCase(caseData.caseNo);
        await caseTabs.open('notes');
        const noteText = await createOwnNote(page, () => caseNoteListPage.openNoteForm(), 'Edit Note List', caseNoteListPage.noteList);
        const updatedText = uniqueNote('Edited Note List');
        await caseNoteListPage.navigateToEditNote(noteText);
        await noteForm.editNote(updatedText, noteText);
        await noteForm.saveEditedNote();
        await caseNoteListPage.verifyEditNote();
        await caseNoteListPage.noteList.expectListed(updatedText);
        await caseNoteListPage.noteList.expectNotListed(noteText);
    });

    test('Edit Note from Note Tile ', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const noteForm = new NoteForm(page);
        await menu.searchForCase(caseData.caseNo);
        const noteText = await createOwnNote(page, () => caseDashboardSection.openNoteForm(), 'Edit Note Tile', caseDashboardSection.noteList);
        const updatedText = uniqueNote('Edited Note Tile');
        await caseDashboardSection.navigateToEditNote(noteText);
        await noteForm.editNote(updatedText, noteText);
        await noteForm.saveEditedNote();
        await caseDashboardSection.verifyEditNote();
        await caseDashboardSection.noteList.expectListed(updatedText);
        await caseDashboardSection.noteList.expectNotListed(noteText);
    });
    test('Update Settlement Note @smoke', async ({ page }) => {
        test.setTimeout(60000);
        const menu = new Menu(page);
        await menu.searchForCase(settlementData.caseNo);
        const caseSummarySection = new CaseSummarySection(page);
        await caseSummarySection.hoverOverInjuryDetails();
        const settlementSection = new SettlementSection(page);
        await settlementSection.openSettlementPanel();
        await settlementSection.openSettlementNotes();
        const noteForm = new NoteForm(page);
        const settlementNotesSection = new SettlementNotesSection(page);
        const noteText = await createOwnNote(page, () => settlementNotesSection.openAddNewSettlementNote(), 'Edit Settlement Note');
        const updatedText = uniqueNote('Edited Settlement Note');
        await settlementNotesSection.noteList.edit(noteText);
        await noteForm.editNote(updatedText, noteText);
        await noteForm.saveEditedNote();
        await settlementNotesSection.noteList.expectListed(updatedText);
        await settlementNotesSection.noteList.expectNotListed(noteText);
    })
    test('Edit Negotiation Note @smoke', async ({ page }) => {
        test.setTimeout(60000);
        const menu = new Menu(page);
        const caseSummarySection = new CaseSummarySection(page);
        const settlementSection = new SettlementSection(page);
        const negotiationSection = new NegotiationSection(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const noteForm = new NoteForm(page);
        await menu.searchForCase(settlementData.caseNo);
        await caseSummarySection.hoverOverInjuryDetails();
        await settlementSection.openSettlementPanel();
        await settlementSection.openNegotiations();
        const noteText = await createOwnNote(page, () => negotiationSection.openAddNewNegotiationNote(), 'Edit Negotiation Note');
        const updatedText = uniqueNote('Edited Negotiation Note');
        await negotiationSection.noteList.edit(noteText);
        await noteForm.editNote(updatedText, noteText);
        await noteForm.saveEditedNote();
        await negotiationSection.noteList.expectListed(updatedText);
        await negotiationSection.noteList.expectNotListed(noteText);
        
    })
});