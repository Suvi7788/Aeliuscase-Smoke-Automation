const { expect } = require('@playwright/test');
const messageData = require('../../data/messageData.json');
const { resolveCaseNo, caseOptionName } = require('../../config/testCase');
const { RecordPanel } = require('./RecordPanel');

/**
 * New / Edit Phone Message panel (opened from the message list, the top-bar "New Phone Message" icon or a
 * case's "Add Phone message" option).
 * Recipient ("For") and task assignee are always the logged-in automation account (messageData.AssigneeValue),
 * so no real user is notified.
 */
class MessageForm extends RecordPanel {
    constructor(page) {
        super(page, page.locator('p-autocomplete[formcontrolname="phoneCallMessageAssignee"]'));
        this.caseInput = this.root.locator('p-autocomplete[formcontrolname="phoneCallMessageCases"] input');
        this.subject = this.root.locator('input[formcontrolname="subject"]');
        this.forField = this.root.locator('p-autocomplete[formcontrolname="phoneCallMessageAssignee"]');
        this.taskDate = this.root.locator('p-calendar[formcontrolname="taskDate"] input');
        this.taskAssignee = this.root.locator('p-autocomplete[formcontrolname="caseTaskAssigneeId"]');
        this.details = this.root.locator('div.ql-editor').first();
    }

    // Suggestions are rendered in an overlay panel; selected values are also role=option (tokens), so a
    // suggestion is located inside the overlay only
    suggestion(name) {
        return this.page.locator('.p-autocomplete-panel').getByRole('option', { name }).first();
    }

    // Picks the automation account in a user autocomplete and checks it is the only selected user
    async pickAutomationUser(field, searchText) {
        const input = field.locator('input[role="combobox"]');
        await input.click();
        await input.fill(searchText);
        await this.suggestion(messageData.AssigneeValue).click();
        await expect(field.locator('li.p-autocomplete-token')).toHaveText([messageData.AssigneeValue]);
    }

    async selectCase(caseNo) {
        const resolved = resolveCaseNo(caseNo);
        await this.caseInput.click();
        await this.caseInput.fill(resolved);
        await this.suggestion(caseOptionName(resolved)).click();
    }

    // Fills a new message for the automation case, addressed to the automation account
    async fillMessage({ subject, details }, caseNo = messageData.caseNo) {
        await this.expectOpen();
        await this.selectCase(caseNo);
        await this.subject.fill(subject);
        await this.pickAutomationUser(this.forField, messageData.user);
        await this.details.fill(details);
    }

    // "Add Task": a task date makes the (required) Assignee field appear; the task goes to the automation account
    async addTask(daysFromNow = 1) {
        const due = new Date();
        due.setDate(due.getDate() + daysFromNow);
        const pad = (n) => String(n).padStart(2, '0');
        await this.taskDate.click();
        await this.taskDate.pressSequentially(`${pad(due.getMonth() + 1)}/${pad(due.getDate())}/${due.getFullYear()}`);
        await this.taskDate.press('Tab');
        await expect(this.taskAssignee).toBeVisible();
        await this.pickAutomationUser(this.taskAssignee, messageData.AssigneeClick);
    }

    async replaceDetails(currentDetails, newDetails) {
        await this.expectOpen();
        await expect(this.details).toHaveText(currentDetails);
        await this.details.fill(newDetails);
    }

    // Save and verify the API call succeeded (a toast alone is not proof). Returns the response body.
    async save(method, toast) {
        const response = await this.saveAndVerify(
            r => r.method() === method && /\/api\/PhoneCallMessage$/i.test(new URL(r.url()).pathname), 'Phone message');
        const body = await response.json();
        expect(body.succeeded, `Phone message ${method} failed: ${JSON.stringify(body.errors)}`).toBe(true);
        await expect(this.page.locator('div.p-toast-detail', { hasText: toast })).toBeVisible();
        return body;
    }

    async saveNew() {
        return this.save('POST', 'Record successfully created');
    }

    async saveUpdate() {
        return this.save('PUT', 'Record successfully updated');
    }
}

module.exports = { MessageForm };
