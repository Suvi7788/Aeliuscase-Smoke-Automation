const { test } = require("@playwright/test");
const taskData = require("../../data/taskData.json");
const routes = require("../../config/routes");
const { Menu } = require("../../pages/Menu");
const { FirmTaskListPage } = require("../../pages/FirmTaskListPage");
const { CaseTaskListPage } = require("../../pages/CaseTaskListPage");
const { CaseOverviewPage } = require("../../pages/CaseOverviewPage");
const { createOwnTask, deleteOwnTask, restoreOwnDeletedTask, taskTracker } = require("../utils/taskSetup");

// Each test creates its own task, deletes it and restores exactly that task (never another deleted task);
// the tracker removes the task afterwards.
const ownTasks = taskTracker();

test.describe('Delete Task', () => {
    test.beforeEach(async ({ page }) => {
        ownTasks.attach(page);
        await page.goto('/dashboard');
    });

    test.afterEach(async ({ page }) => {
        await ownTasks.cleanup(page);
    });

    test('Restore Deleted Task From Firm Task List', async ({ page }) => {
        const firmTaskListPage = new FirmTaskListPage(page);
        await new Menu(page).navigate("task", "tasksInbox");
        const task = await createOwnTask(page, () => firmTaskListPage.openTaskForm(), 'Restore Firm Task List', firmTaskListPage.taskList);
        const id = await deleteOwnTask(page, firmTaskListPage.taskList, task.subject);
        await restoreOwnDeletedTask(page, firmTaskListPage.taskList, task.subject, id);
        // Persistence: active again after a reload
        await page.goto(routes.taskList);
        await firmTaskListPage.taskList.expectListed(task.subject);
    });

    test('Restore Deleted Task From Case Task List @smoke', async ({ page }) => {
        const caseTaskListPage = new CaseTaskListPage(page);
        await new Menu(page).searchForCase(taskData.caseNo);
        await new CaseOverviewPage(page).caseTabs.open('tasks');
        const task = await createOwnTask(page, () => caseTaskListPage.openTaskForm(), 'Restore Case Task List', caseTaskListPage.taskList);
        const id = await deleteOwnTask(page, caseTaskListPage.taskList, task.subject);
        await restoreOwnDeletedTask(page, caseTaskListPage.taskList, task.subject, id);
        // Persistence: active again after a reload
        await page.reload();
        await caseTaskListPage.taskList.expectListed(task.subject);
    });
});
