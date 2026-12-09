const { test } = require("@playwright/test");
const taskData = require("../data/taskData.json");
const { Menu } = require("../pages/Menu");
const { TaskForm } = require("../pages/components/TaskForm");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");
const { FirmTaskListPage } = require("../pages/FirmTaskListPage");
const { FirmDashboardPage } = require("../pages/FirmDashboardPage");
const { CaseTaskListPage } = require("../pages/CaseTaskListPage");
const { CaseOverviewPage } = require("../pages/CaseOverviewPage");
const { uniqueTask, createOwnTask } = require("./utils/taskSetup");
const { taskTracker } = require("./utils/taskSetup");

// Every task a test saves here is removed afterwards (by the id its own save returned)
const ownTasks = taskTracker();
test.beforeEach(async ({ page }) => { ownTasks.attach(page); });
test.afterEach(async ({ page }) => { await ownTasks.cleanup(page); });

// Each test creates its own task, edits its description and checks the saved task shows the new text
async function updateAndVerify(page, list, listPage, task, label) {
    const taskForm = new TaskForm(page);
    const updated = uniqueTask(label).description;
    await list.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
    await taskForm.verifyTaskView(task.subject, task.description);
    await taskForm.navigateToEdit(task.subject);
    await taskForm.editTaskDetails(updated, task.description);
    await taskForm.saveEditedTask();
    await listPage.verifyRecordUpdate();
    // Persistence: re-open the task (reloaded from the server) and check the new description
    await list.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
    await taskForm.verifyTaskView(task.subject, updated);
}

test.describe('Update Task', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });
    test('Update Task From Firm Dashboard', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        // The Upcoming Tasks tile lists today's tasks: due today (0 days)
        const task = await createOwnTask(page, () => firmDashboardPage.openTaskForm(), 'Update Firm Dashboard', firmDashboardPage.taskList, 0);
        await updateAndVerify(page, firmDashboardPage.taskList, firmDashboardPage, task, 'Updated Firm Dashboard');
    })

    test('Update Task From Firm Task List', async ({ page }) => {
        const menu = new Menu(page);
        const firmTaskListPage = new FirmTaskListPage(page);
        await menu.navigate("task","tasksInbox");
        const task = await createOwnTask(page, () => firmTaskListPage.openTaskForm(), 'Update Firm Task List', firmTaskListPage.taskList);
        await updateAndVerify(page, firmTaskListPage.taskList, firmTaskListPage, task, 'Updated Firm Task List');
    })

    test('Update Task From Case Dashboard', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        await menu.searchForCase(taskData.caseNo);
        const task = await createOwnTask(page, () => caseDashboardSection.openTaskForm(), 'Update Case Dashboard', caseDashboardSection.taskList);
        await updateAndVerify(page, caseDashboardSection.taskList, caseDashboardSection, task, 'Updated Case Dashboard');
    })

    test('Update Task From Case Task List @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseTaskListPage = new CaseTaskListPage(page);
        const caseOverviewPage = new CaseOverviewPage(page);
        await menu.searchForCase(taskData.caseNo);
        await caseOverviewPage.caseTabs.open('tasks');
        const task = await createOwnTask(page, () => caseTaskListPage.openTaskForm(), 'Update Case Task List', caseTaskListPage.taskList);
        await updateAndVerify(page, caseTaskListPage.taskList, caseTaskListPage, task, 'Updated Case Task List');
    })
})
