const { test } = require("@playwright/test");
const SettlementSection = require("../../../pages/case/SettlementSection");
const SettlementNotesSection = require("../../../pages/case/SettlementNotesSection");
const NegotiationSection = require("../../../pages/case/NegotiationSection");
const { createOwnNote, noteTracker } = require("../../utils/noteSetup");

// Each test adds its own note to the list it prints (removed afterwards by the tracker), so the print
// preview is never empty and can be checked for that note.
const ownNotes = noteTracker();

test.beforeEach(async ({ page }) => {
    ownNotes.attach(page);
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await ownNotes.cleanup(page);
});

test.describe('Print Settlement Note List', () => {
    test('Print Settlement Note List @smoke', async ({ page }) => {
        // Settlements panel of the automation case's injury (settlementData.injuryAdj)
        const settlementSection = new SettlementSection(page);
        const settlementNotesSection = new SettlementNotesSection(page);
        await settlementSection.open();
        await settlementSection.openSettlementNotes();
        const noteText = await createOwnNote(page, () => settlementNotesSection.openAddNewSettlementNote(), 'Print Settlement Note', settlementNotesSection.noteList);
        await settlementNotesSection.printNoteList();
        await settlementNotesSection.verifyPrintNoteList(noteText);
    });

    test('Print Negotiation Note List @smoke', async ({ page }) => {
        const settlementSection = new SettlementSection(page);
        const negotiationSection = new NegotiationSection(page);
        const settlementNotesSection = new SettlementNotesSection(page);
        await settlementSection.open();
        await settlementSection.openNegotiations();
        const noteText = await createOwnNote(page, () => negotiationSection.openAddNewNegotiationNote(), 'Print Negotiation Note', negotiationSection.noteList);
        await settlementNotesSection.printNoteList();
        await settlementNotesSection.verifyPrintNoteList(noteText);
    });
});
