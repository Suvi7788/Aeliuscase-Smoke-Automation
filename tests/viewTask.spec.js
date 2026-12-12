const { test } = require("@playwright/test");
const taskData = require("../data/taskData.json");
const { Menu } = require("../pages/Menu");
const { TaskForm } = require("../pages/components/TaskForm");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");
const { FirmTaskListPage } = require("../pages/FirmTaskListPage");
const { FirmDashboardPage } = require("../pages/FirmDashboardPage");
const { CaseTaskListPage } = require("../pages/CaseTaskListPage");
const { CaseOverviewPage } = require("../pages/CaseOverviewPage");
const { createOwnTask } = require("./utils/taskSetup");
const { taskTracker } = require("./utils/taskSetup");

// Every task a test saves here is removed afterwards (by the id its own save returned)
const ownTasks = taskTracker();
test.beforeEach(async ({ page }) => { ownTasks.attach(page); });
test.afterEach(async ({ page }) => { await ownTasks.cleanup(page); });

// Each test creates its own uniquely labelled task (assigned to the automation account) and views only that task
test.describe('View Task', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });
    test('View Task From Firm Dashboard', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        const taskForm = new TaskForm(page);
        // The Upcoming Tasks tile lists today's tasks: due today (0 days)
        const task = await createOwnTask(page, () => firmDashboardPage.openTaskForm(), 'View Firm Dashboard', firmDashboardPage.taskList, 0);
        await firmDashboardPage.taskList.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
        await taskForm.verifyTaskView(task.subject, task.description);
    })

    test('View Task From Firm Task List', async ({ page }) => {
        const menu = new Menu(page);
        const firmTaskListPage = new FirmTaskListPage(page);
        const taskForm = new TaskForm(page);
        await menu.navigate("task","tasksInbox");
        const task = await createOwnTask(page, () => firmTaskListPage.openTaskForm(), 'View Firm Task List', firmTaskListPage.taskList);
        await firmTaskListPage.taskList.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
        await taskForm.verifyTaskView(task.subject, task.description);
    })

    test('View Task From Case Dashboard', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const taskForm = new TaskForm(page);
        await menu.searchForCase(taskData.caseNo);
        const task = await createOwnTask(page, () => caseDashboardSection.openTaskForm(), 'View Case Dashboard', caseDashboardSection.taskList);
        await caseDashboardSection.taskList.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
        await taskForm.verifyTaskView(task.subject, task.description);
    })

    test('View Task From Case Task List @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseTaskListPage = new CaseTaskListPage(page);
        const taskForm = new TaskForm(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(taskData.caseNo);
        await caseOverview.caseTabs.open('tasks');
        const task = await createOwnTask(page, () => caseTaskListPage.openTaskForm(), 'View Case Task List', caseTaskListPage.taskList);
        await caseTaskListPage.taskList.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
        await taskForm.verifyTaskView(task.subject, task.description);
    })
})
