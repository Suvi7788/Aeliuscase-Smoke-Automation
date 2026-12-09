const { taskList } = require('./components/RecordList');
const { expect } = require('@playwright/test');
const { BasePage } = require('./BasePage');
const endpoints = require('../config/endpoints');
const routes = require('../config/routes');

class FirmTaskListPage extends BasePage {
    constructor(page) {
        super(page)
        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        this.taskList = taskList(page, { searchBox: page.getByRole('textbox', { name: 'Search Task' }) });
        this.AddTaskBtn = page.locator("//button[@ptooltip='Create New Task']");
        this.taskSubject = page.getByText('Test Automation Task - Subject').first();
        this.printOptionDropdown = page.getByRole('combobox', { name: 'Option' });
        this.taskPrintOptionDropdown = page.getByRole('combobox', { name: 'Choose Action' });
        this.deleteConfermationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
        this.taskDeleteBtn = page.locator("//button[@ptooltip='Delete Task']").first();
        this.DeletedTasks = page.getByRole('button', { name: 'Deleted Task' }).first();
        this.restoreDeletedTaskBtn = page.locator("//button[@ptooltip='Restore Task']").first();
        this.confirmRestoreTask = page.getByRole('button', { name: 'Proceed' }).first();
    }

    async openTaskForm() {
        await this.AddTaskBtn.click();
    }

    //Verify Task Creation
    async verifyTaskCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async verifyTaskInTaskList() {
        await this.gotoAndWaitForAPI(routes.taskList, endpoints.GetTaskList);
    }

    // Filter the task list server-side (list is lazy-loaded oldest-first, so new tasks are not on the first page)
    async searchTask(text) {
        const searchBox = this.page.getByRole('textbox', { name: 'Search Task' });
        await Promise.all([
            this.page.waitForResponse(r => r.url().includes('/api/CaseTask/GetTaskMainList') && r.url().includes('searchText=')),
            searchBox.fill(text).then(() => searchBox.press('Enter')),
        ]);
    }

    async viewAddedTask() {
        await this.taskSubject.click();
    }

    async verifyRecordUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
    }

    async verifyTaskListNavigation() {
        await expect(this.page).toHaveURL(/\/dashboard\/list-task\//);
    }

    async navigateToAllTaskList() {
        await this.page.getByText('All', { exact: true }).click();
    }

    async navigateToPrintOptionDropdown() {
        await this.printOptionDropdown.click();
    }

    async navigateToPrintOptionThisWeek() {
        await this.page.getByText('This Week', { exact: true }).click();
    }

    async navigateToTaskPrintOptionDropdown() {
        await this.taskPrintOptionDropdown.click();
    }

    async deleteTask() {
        await expect(this.taskDeleteBtn)
            .toBeVisible();
        await this.taskDeleteBtn.click();
        await this.deleteConfermationMsg.click();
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
}
module.exports = { FirmTaskListPage };
