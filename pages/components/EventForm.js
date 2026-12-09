const { expect } = require('@playwright/test');
const eventData = require("../../data/eventData.json");
const { RecordPanel } = require('./RecordPanel');

class EventForm {
    constructor(page) {
        // Stable form-control name (the old XPath depended on Angular validation-state classes)
        const assigneeFiled = 'p-autocomplete[formcontrolname="caseEventAssigneeId"] input[role="combobox"]';
        const subjectFiled = 'input[formcontrolname="subject"]';
        const descriptionFiled = ".ql-editor";

        this.page = page;
        this.panel = new RecordPanel(page, page.locator('p-autocomplete[formcontrolname="caseEventAssigneeId"]'));
        this.eventType = 'Appt With Attorney';
        // PrimeNG dropdown: accessible name is the placeholder ('Select Type') until a value is chosen
        this.TypeField = this.panel.root.locator('p-dropdown[formcontrolname="caseEventTypesId"]');
        this.TypeSelected = this.panel.root.getByRole('combobox', { name: this.eventType, exact: true });
        this.TypeValue = page.getByRole('option', { name: this.eventType, exact: true });
        this.Subject = page.locator(subjectFiled);
        this.Assignee = page.locator(assigneeFiled);
        // Approved automation account only (exact name avoids partial matches on other users)
        this.AssigneeValue = page.getByRole('option', { name: eventData.AssigneeValue, exact: true });
        // 'Calculate days' moves the 'When' date to today + N days
        this.CalculateDays = page.locator('input[formcontrolname="calculateDays"]');
        this.Description = page.locator(descriptionFiled);
        this.SaveBtn = page.getByRole('button', { name: 'Save', exact: true });
        // Edit panel (title 'Edit Event - ID <n>')
        this.editPanel = new RecordPanel(page, page.getByRole('heading', { name: /Edit Event - ID \d+/ }));
    }

    async fillEventForm(caseNo, Subject, Assignee, Description, daysFromNow = 1) {
        await this.panel.expectOpen();
        await this.Subject.fill(Subject);
        await this.Assignee.fill(Assignee);
        await this.AssigneeValue.click();
        await this.CalculateDays.fill(String(daysFromNow));
        await this.CalculateDays.press('Tab');
        await this.Description.fill(Description);
        // Choosing an assignee ticks 'Record time for this Event', which makes 'Hours *' mandatory
        await this.panel.untickTimeRecording('Record time for this Event');
        await this.selectEventType();
    }

    // Type is required. The dropdown overlay can close while the form re-renders (e.g. after the Time & Billing
    // section changes), leaving Type empty so Save silently does nothing: select, confirm, retry if needed.
    async selectEventType() {
        await expect(async () => {
            if (await this.TypeSelected.isVisible()) return;
            await this.TypeField.click();
            await expect(this.TypeValue).toBeVisible({ timeout: 3000 });
            await this.TypeValue.click({ timeout: 3000 });
            await expect(this.TypeSelected).toBeVisible({ timeout: 2000 });
        }).toPass({ timeout: 20000 });
    }

    async submitEventForm() {
        await this.SaveBtn.click();
    }

    // Save a NEW event: waits for the create API call (POST {baseApiUrl}/CaseEvent), asserts success and panel closed
    async saveNewEvent() {
        return this.panel.saveAndVerify(
            req => req.method() === 'POST' && /\/api\/CaseEvent\/?$/i.test(new URL(req.url()).pathname),
            'event');
    }

    // Assert the saved event subject is listed on the current screen
    async verifyEventListed(subject) {
        await expect(this.page.getByText(subject).first()).toBeVisible();
    }

    // View panel of one event: toolbar 'Event - ID <n> ...' (Edit / Close), then 'Subject : <subject>' and the
    // description
    viewPanel(subject) {
        const toolbar = this.page.getByRole('toolbar')
            .filter({ hasText: /Event - ID \d+/ })
            .filter({ has: this.page.getByRole('button', { name: 'Edit', exact: true }) });
        return this.page.locator('div').filter({ has: toolbar }).filter({ hasText: `Subject : ${subject}` }).last();
    }

    async verifyEventView(subject, description) {
        const panel = this.viewPanel(subject);
        await expect(panel).toBeVisible();
        await expect(panel.getByText(description, { exact: true })).toBeVisible();
    }

    // Replace the description of the opened event with exactly the given (unique) text. The form loads the event
    // asynchronously: wait for the original text first so the new text is not overwritten.
    async editEventDescription(updatedDescription, originalDescription) {
        await this.editPanel.expectOpen();
        const editor = this.editPanel.root.locator('.ql-editor');
        await expect(editor).toContainText(originalDescription);
        await editor.fill(updatedDescription);
        await expect(editor).toContainText(updatedDescription);
        await this.editPanel.untickTimeRecording('Record time for this Event');
        await expect(this.editPanel.saveBtn).toBeEnabled();
    }

    // Save an EDITED event: EventService.update() = PUT {baseApiUrl}/CaseEvent; asserts success and panel closed
    async saveEditedEvent() {
        return this.editPanel.saveAndVerify(
            req => req.method() === 'PUT' && /\/api\/CaseEvent\/?$/i.test(new URL(req.url()).pathname),
            'event update');
    }

    async editEventForm(Assignee, Description) {
        await this.Assignee.fill(Assignee);
        await this.AssigneeValue.waitFor();
        await this.AssigneeValue.click();
        await this.Description.fill(Description);
    }
}

module.exports = { EventForm };
