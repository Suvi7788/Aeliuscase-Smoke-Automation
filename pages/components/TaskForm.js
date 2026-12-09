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
    }

    async fillTaskForm(caseNo, Subject, Assignee, Description) {
        await this.panel.expectOpen();
        await this.Subject.fill(Subject);
        await this.Assignee.fill(Assignee);
        await this.AssigneeValue.click();
        await this.CalculateDays.fill("5");
        await this.Description.fill(Description);
        // Choosing an assignee ticks 'Record time for this Task', which makes 'Hours *' mandatory
        await this.panel.untickTimeRecording('Record time for this Task');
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

    async navigateToEdit() {
        await this.editBtn.click();
    }

    async editTaskDetails(updatedDetails) {
        await this.Description.fill(updatedDetails);
    }

    async verifyTaskView() {
        await expect(this.TaskSubject).toBeVisible();
    }
} module.exports = { TaskForm };