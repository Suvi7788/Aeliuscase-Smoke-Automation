const { test } = require("@playwright/test");
const taskData = require("../../data/taskData.json");
const { Menu } = require("../../pages/Menu");
const { CaseDashboardSection } = require("../../pages/case/CaseDashboardSection");
const { FirmTaskListPage } = require("../../pages/FirmTaskListPage");
const { FirmDashboardPage } = require("../../pages/FirmDashboardPage");
const { CaseTaskListPage } = require("../../pages/CaseTaskListPage");
const { CaseOverviewPage } = require("../../pages/CaseOverviewPage");
const { createOwnTask } = require("../utils/taskSetup");
const { taskTracker } = require("../utils/taskSetup");

// Every task a test saves here is removed afterwards (by the id its own save returned)
const ownTasks = taskTracker();
test.beforeEach(async ({ page }) => { ownTasks.attach(page); });
test.afterEach(async ({ page }) => { await ownTasks.cleanup(page); });

// Each test creates its own task and deletes only that task (soft delete: restorable under 'Deleted Task')
test.describe('Delete Task', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });
    test('Delete Task From Firm Dashboard', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        // The Upcoming Tasks tile lists today's tasks: due today (0 days)
        const task = await createOwnTask(page, () => firmDashboardPage.openTaskForm(), 'Delete Firm Dashboard', firmDashboardPage.taskList, 0);
        await firmDashboardPage.taskList.delete(task.subject, () => firmDashboardPage.verifyDeleteTask());
    })

    test('Delete Task From Firm Task List', async ({ page }) => {
        const menu = new Menu(page);
        const firmTaskListPage = new FirmTaskListPage(page);
        await menu.navigate("task", "tasksInbox");
        const task = await createOwnTask(page, () => firmTaskListPage.openTaskForm(), 'Delete Firm Task List', firmTaskListPage.taskList);
        await firmTaskListPage.taskList.delete(task.subject, () => firmTaskListPage.verifyDeleteTask());
    })

    test('Delete Task From Case Dashboard @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        await menu.searchForCase(taskData.caseNo);
        const task = await createOwnTask(page, () => caseDashboardSection.openTaskForm(), 'Delete Case Dashboard', caseDashboardSection.taskList);
        await caseDashboardSection.taskList.delete(task.subject, () => caseDashboardSection.verifyDeleteTask());
    })

    // (was misnamed 'Create Task From Case Task List')
    test('Delete Task From Case Task List', async ({ page }) => {
        const menu = new Menu(page);
        const caseTaskListPage = new CaseTaskListPage(page);
        await menu.searchForCase(taskData.caseNo);
        await new CaseOverviewPage(page).caseTabs.open('tasks');
        const task = await createOwnTask(page, () => caseTaskListPage.openTaskForm(), 'Delete Case Task List', caseTaskListPage.taskList);
        await caseTaskListPage.taskList.delete(task.subject, () => caseTaskListPage.verifyDeleteTask());
    })
})
