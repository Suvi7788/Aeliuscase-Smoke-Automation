const { taskList } = require('./components/RecordList');
const { TaskForm } = require("./components/TaskForm");
const { expect } = require("@playwright/test");
const { BasePage } = require('./BasePage');
const endpoints = require('../config/endpoints');
const routes = require('../config/routes');

class CaseTaskListPage extends BasePage {
    constructor(page) {
        super(page);
        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        this.taskList = taskList(page, { searchBox: page.getByRole('textbox', { name: 'Search Task' }) });
        this.taskForm = new TaskForm(page);

        const addTaskBtn = "//button[@ptooltip='Create New Task']";
        this.AddTaskBtn = page.locator(addTaskBtn);
        this.deleteConfermationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
        this.DeletedTasks = page.getByRole('button', { name: 'Deleted Task' }).first();
        this.restoreDeletedTaskBtn = page.locator("//button[@ptooltip='Restore Task']").first();
        this.confirmRestoreTask = page.getByRole('button', { name: 'Proceed' }).first();
        this.deleteConfirmationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();

    }
    async openTaskForm() {
        await this.waitForAPIResponse(endpoints.getCaseTaskList);
        await this.AddTaskBtn.click();
    }

    async verifyTaskCreation() {
        // await this.waitForAPIResponse(endpoints.createTask);
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async verifyTaskInTaskList(caseId) {
        await this.gotoAndWaitForAPI(routes.caseTaskList(caseId), endpoints.GetTaskList);
    }


    async verifyRecordUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
    }


    async verifyDeleteTask() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }

    async restoreDeletedTask() {
        await this.DeletedTasks.click();
        await expect(this.restoreDeletedTaskBtn)
            .toBeVisible();

        await this.restoreDeletedTaskBtn.click();
        await this.confirmRestoreTask.click();
    }

    async verifyRestoreTask() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully Restore the task' })).toBeVisible();
    }

    async verifyTaskListNavigation() {
        await expect(this.page).toHaveURL(/\/dashboard\/list-task\//);
    }

    async verifyDeleteEvent() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }
}
module.exports = { CaseTaskListPage };
