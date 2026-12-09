const { expect } = require('@playwright/test');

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

        // Create-note panel (title: 'Create Note' / 'New Settlement Note' / 'New Negotiations Note').
        // Opens as a sidebar on the dashboard but inline (split view) on the Notes tab, so scope to the
        // innermost container holding both the Save toolbar and the note's time-recording field.
        this.createPanel = page.locator('div')
            .filter({ has: page.getByRole('toolbar').filter({ has: page.getByRole('button', { name: 'Save', exact: true }) }) })
            .filter({ has: page.getByRole('checkbox', { name: 'Record time for this Note' }) })
            .last();
        this.createPanelSaveBtn = this.createPanel.getByRole('button', { name: 'Save', exact: true });
        // Ticked by default; makes 'Hours *' mandatory and would also create a time/billing entry
        this.recordTimeCheckbox = this.createPanel.getByRole('checkbox', { name: 'Record time for this Note' });

    }
    async fillNoteForm(Description) {
        await expect(this.createPanel).toBeVisible();
        await this.Description.fill(Description);
        await this.disableTimeRecording();
    }

    async disableTimeRecording() {
        // PrimeNG renders the real checkbox input visually hidden: read state from it, toggle via the visible label
        if (await this.recordTimeCheckbox.count() && await this.recordTimeCheckbox.isChecked()) {
            await this.createPanel.getByText('Record time for this Note', { exact: true }).click();
            await expect(this.recordTimeCheckbox).not.toBeChecked();
        }
    }

    async submitNoteForm() {
        await this.SaveBtn.click();
    }

    // Save a NEW note: waits for the create API call, asserts it succeeded and the panel closed
    async saveNewNote() {
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /note/i.test(new URL(r.url()).pathname)),
            this.createPanelSaveBtn.click(),
        ]);
        expect(response.ok(), `Create note API ${response.url()} returned ${response.status()}`).toBeTruthy();
        await expect(this.createPanel).toBeHidden();
        return response;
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

    async verifyNoteView() {
        await expect(this.noteViewVerify).toBeVisible();
    }

    async editNote(updatedDescription) {
        await this.Description.fill(updatedDescription + Date.now());
    }

    async assigneeClickCaseDashboard() {
        await this.ClickAssigneeValueDashboard.click();
    }
}
module.exports = { NoteForm };