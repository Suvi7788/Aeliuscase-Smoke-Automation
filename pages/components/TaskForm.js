const { expect } = require('@playwright/test');
const taskData = require("../../data/taskData.json");
const { RecordPanel } = require('./RecordPanel');
class TaskForm {
    constructor(page) {
        this.page = page;
        const subjectFiled = 'input[formcontrolname="subject"]';
        this.Subject = page.locator(subjectFiled);
        // Stable form-control name (the old XPath depended on Angular validation-state classes)
        const assigneeFiled = 'p-autocomplete[formcontrolname="caseTaskAssigneeId"] input[role="combobox"]';
        const descriptionFiled = ".ql-editor";

        this.Subject = page.locator(subjectFiled);
        this.Assignee = page.locator(assigneeFiled);
        // Approved automation account only (exact name avoids partial matches on other users)
        this.AssigneeValue = page.getByRole('option', { name: taskData.AssigneeValue, exact: true });
        this.Description = page.locator(descriptionFiled);
        this.CalculateDays = page.locator('input[formcontrolname="calculateDays"]');
        this.SaveBtn = page.getByRole('button', { name: 'Save', exact: true });
        this.editBtn = page.getByRole('button', { name: 'Edit', exact: true });
        this.TaskSubject = page.locator('p').filter({ hasText: 'Test Automation Task - Description' }).first();
        this.panel = new RecordPanel(page, page.locator('p-autocomplete[formcontrolname="caseTaskAssigneeId"]'));
        // Edit panel (title 'Edit Task'); the create panel above has no such title
        this.editPanel = new RecordPanel(page, page.getByText('Edit Task', { exact: true }));
    }

    // View panel of one task: its toolbar reads 'Task : <subject> - <status>' with Edit / Close buttons
    viewToolbar(subject) {
        return this.page.getByRole('toolbar').filter({ hasText: `Task : ${subject}` });
    }

    // daysFromNow: due date = today + N days ('Calculate days'); the firm dashboard tile lists only today's tasks
    async fillTaskForm(caseNo, Subject, Assignee, Description, daysFromNow = 5) {
        await this.panel.expectOpen();
        await this.Subject.fill(Subject);
        await this.Assignee.fill(Assignee);
        await this.AssigneeValue.click();
        await this.CalculateDays.fill(String(daysFromNow));
        await this.Description.fill(Description);
        // Choosing an assignee ticks 'Record time for this Task', which makes 'Hours *' mandatory
        const enforced = await this.panel.untickTimeRecording('Record time for this Task');
        if (enforced) await this.recordMinimalTime();
    }

    // Tasks created from a document must record time (the checkbox is ticked and disabled): enter the minimum,
    // non-billable, for the automation assignee. (UAT 2026-12: the whole Time & Billing section is disabled while
    // 'Hours *' stays mandatory, so such a task cannot be saved - reported as an application defect.)
    async recordMinimalTime() {
        const hours = this.panel.root.locator('input[formcontrolname="hours"]');
        await expect(hours, 'Time recording is enforced but the mandatory Hours field is disabled (application defect)').toBeEnabled();
        await hours.fill('0.1');
        await expect(this.panel.root.getByText('Hours is required.')).toBeHidden();
    }

    // Save a NEW task: waits for the create API call, asserts success and that the panel closed
    async saveNewTask() {
        return this.panel.saveAndVerify(
            // CaseTaskService.create(): POST {baseApiUrl}/CaseTask
            req => req.method() === 'POST' && /\/api\/CaseTask\/?$/i.test(new URL(req.url()).pathname),
            'task');
    }

    // Assert the saved task subject is listed on the current screen
    async verifyTaskListed(subject) {
        await expect(this.page.getByText(subject).first()).toBeVisible();
    }

    async submitTaskForm() {
        await this.SaveBtn.click();
    }

    async navigateToEdit(subject) {
        await this.viewToolbar(subject).getByRole('button', { name: 'Edit', exact: true }).click();
    }

    // Replace the description with exactly the given (unique) text. The form loads the task asynchronously:
    // wait for the original text first so the new text is not overwritten.
    async editTaskDetails(updatedDescription, originalDescription) {
        await this.editPanel.expectOpen();
        const editor = this.editPanel.root.locator('.ql-editor');
        await expect(editor).toContainText(originalDescription);
        await editor.fill(updatedDescription);
        await expect(editor).toContainText(updatedDescription);
        await this.editPanel.untickTimeRecording('Record time for this Task');
        await expect(this.editPanel.saveBtn).toBeEnabled();
    }

    // Save an EDITED task: CaseTaskService.update() = PUT {baseApiUrl}/CaseTask; asserts success and panel closed
    async saveEditedTask() {
        return this.editPanel.saveAndVerify(
            req => req.method() === 'PUT' && /\/api\/CaseTask\/?$/i.test(new URL(req.url()).pathname),
            'task update');
    }

    // The view panel shows this task: subject in its toolbar and the expected description
    async verifyTaskView(subject, description) {
        const toolbar = this.viewToolbar(subject);
        await expect(toolbar).toBeVisible();
        const viewPanel = this.page.locator('div').filter({ has: toolbar }).filter({ hasText: description }).last();
        await expect(viewPanel).toBeVisible();
    }

    async closeTaskView(subject) {
        await this.viewToolbar(subject).getByRole('button', { name: 'Close', exact: true }).click();
        await expect(this.viewToolbar(subject)).toBeHidden();
    }
} module.exports = { TaskForm };