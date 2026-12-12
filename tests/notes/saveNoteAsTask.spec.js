const { test, expect } = require("@playwright/test");
const { Menu } = require("../../pages/Menu");
const { CaseDashboardSection } = require("../../pages/case/CaseDashboardSection");
const noteData = require("../../data/noteData.json");
const { NoteForm } = require("../../pages/components/NoteForm");
const { CaseTabs } = require("../../pages/case/CaseTabs");
const routes = require("../../config/routes");
const { uniqueNote, noteTracker } = require("../utils/noteSetup");

// Each test saves its own uniquely labelled note with 'Add Task' assigned to the automation user only
// (noteData.AssigneeValue); the note and the task it created are removed afterwards by their ids.
const ownNotes = noteTracker();

test.beforeEach(async ({ page }) => {
    ownNotes.attach(page);
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await ownNotes.cleanup(page);
});

// Fills the open note form, adds the task, saves, and checks the task is listed on the case's Tasks tab
async function saveOwnNoteAsTask(page, label) {
    const noteForm = new NoteForm(page);
    const noteText = uniqueNote(label);
    await noteForm.fillNoteForm(noteText);
    await noteForm.addTaskFor(noteData.AssigneeValue);
    await noteForm.saveNewNoteAsTask();
    const caseId = page.url().match(/case-overview\/(\d+)/)[1];
    await page.goto(routes.caseTaskList(caseId));
    await expect(page.getByText(noteText).first(), 'the task created from the note is not listed').toBeVisible();
}

test.describe('Save Note As Task', () => {
    test('Save Note As Task -Notes Tile-dashboard', async ({ page }) => {
        const caseDashboardSection = new CaseDashboardSection(page);
        await new Menu(page).searchForCase(noteData.caseNo);
        await caseDashboardSection.openNoteForm();
        await saveOwnNoteAsTask(page, 'Note As Task Tile');
    });

    test('Save Note As Task -Notes List', async ({ page }) => {
        const caseDashboardSection = new CaseDashboardSection(page);
        await new Menu(page).searchForCase(noteData.caseNo);
        await new CaseTabs(page).open("notes");
        await caseDashboardSection.openNoteForm();
        await saveOwnNoteAsTask(page, 'Note As Task List');
    });

    test('Create Party Note as a task From Case Dashboard', async ({ page }) => {
        const caseDashboardSection = new CaseDashboardSection(page);
        await new Menu(page).searchForCase(noteData.caseNo);
        await caseDashboardSection.openPartyNoteForm();
        await saveOwnNoteAsTask(page, 'Party Note As Task');
    });

    test('Create Quick Note From Case Dashboard', async ({ page }) => {
        const caseDashboardSection = new CaseDashboardSection(page);
        await new Menu(page).searchForCase(noteData.caseNo);
        await caseDashboardSection.openQuickNoteForm();
        await saveOwnNoteAsTask(page, 'Quick Note As Task');
    });
});
