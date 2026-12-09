const { expect } = require('@playwright/test');
const { RecordPanel } = require('./RecordPanel');

class NoteForm {
    constructor(page) {
        this.page = page;
        this.Description = page.locator(".ql-editor");
        this.SaveBtn = page.getByRole('button', { name: 'Save' });

        // Add task assignee 
        this.addTaskAssignee = page.locator("//div[@class='p-element p-multiselect-label-container']");

        this.ClickAssigneeValue = page.locator("//span[normalize-space()='Raj Patel']");

        this.addTaskAssigneeMessageList = page.locator('p-calendar[formcontrolname="taskDate"] input[role="combobox"]');

        this.addTaskAssigneefill = page.locator("//input[@role='searchbox']");
        // View dialog header is 'View Note - ID <n>' ('View Note' alone also matches the Options menu item)
        this.noteViewVerify = page.getByText(/^View Note - ID \d+/);

        this.ClickAssigneeValueDashboard = page.getByRole('option', { name: 'Automation User' });

        // Create-note panel (title: 'Create Note' / 'New Settlement Note' / 'New Negotiations Note'), shared
        // sidebar/inline handling, time-recording untick and API-verified save live in RecordPanel
        this.panel = new RecordPanel(page, page.getByRole('checkbox', { name: 'Record time for this Note' }));
        this.createPanel = this.panel.root;
        // Edit panel (title 'Edit Note - ID <n>'): its time checkbox is unlabelled, so identify it by the title
        this.editPanel = new RecordPanel(page, page.getByText(/^Edit Note - ID \d+/));

    }
    async fillNoteForm(Description) {
        await this.panel.expectOpen();
        await this.Description.fill(Description);
        await this.disableTimeRecording();
    }

    async disableTimeRecording() {
        await this.panel.untickTimeRecording('Record time for this Note');
    }

    async submitNoteForm() {
        await this.SaveBtn.click();
    }

    // Save a NEW note: waits for the create API call, asserts it succeeded and the panel closed
    async saveNewNote() {
        return this.panel.saveAndVerify(
            req => req.method() === 'POST' && /note/i.test(new URL(req.url()).pathname),
            'note');
    }

    // Assert the saved note text is listed on the current screen
    async verifyNoteListed(noteText) {
        await expect(this.page.getByText(noteText).first()).toBeVisible();
    }

    async fillAddTask() {
        // Step 1: Click on "Add Task" button
        await this.addTaskAssigneeMessageList.click();

        // Step 2: Calculate tomorrow's date (today + 1 day)
        const today = new Date();
        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        const tomorrowDay = tomorrow.getDate().toString();

        // Step 3: Find and click on tomorrow's date in the calendar
        // Try multiple strategies to find the date cell

        // Strategy 1: Direct text match
        try {
            const dateCell = this.TomorrowDate.first();
            await dateCell.click();
        } catch (error) {
            // Strategy 2: Search in all table cells
            const allCells = await this.page.locator('td').all();
            for (const cell of allCells) {
                const cellText = await cell.textContent();
                if (cellText.trim() === tomorrowDay) {
                    await cell.click();
                    break;
                }
            }
        }
    }

    async fillAssignee(AssigneeClick) {
        await this.addTaskAssignee.click();
        await this.addTaskAssigneefill.fill(AssigneeClick);
    }

    async assigneeClick() {
        await this.ClickAssigneeValue.click();
    }

    // Test 2: Save Message as Task (separate test)
    async fillMessageAsTaskTest() {
        // First create the message
        await this.fillMessageForm(noteData.caseNo, noteData.user, noteData.Details);
    }

    // The view panel ('View Note - ID <n>') must show the selected note's own text
    async verifyNoteView(noteText) {
        await expect(this.noteViewVerify).toBeVisible();
        const viewPanel = this.page.locator('div')
            .filter({ has: this.noteViewVerify })
            .filter({ has: this.page.getByText(noteText) })
            .last();
        await expect(viewPanel).toBeVisible();
    }

    // Replace the note text with exactly the given (unique) text so the result can be verified.
    // The edit form loads the note asynchronously and re-renders: wait for the original text first,
    // otherwise the new text is overwritten and Save stays disabled.
    async editNote(updatedDescription, originalDescription) {
        await this.editPanel.expectOpen();
        const editor = this.editPanel.root.locator('.ql-editor');
        await expect(editor).toContainText(originalDescription);
        await editor.fill(updatedDescription);
        await expect(editor).toContainText(updatedDescription);
        await expect(this.editPanel.saveBtn).toBeEnabled();
    }

    // Save an EDITED note: waits for PUT {baseApiUrl}/CaseNote, asserts success and that the panel closed
    async saveEditedNote() {
        return this.editPanel.saveAndVerify(
            req => req.method() === 'PUT' && /\/api\/CaseNote\/?$/i.test(new URL(req.url()).pathname),
            'note update');
    }

    async assigneeClickCaseDashboard() {
        await this.ClickAssigneeValueDashboard.click();
    }
}
module.exports = { NoteForm };