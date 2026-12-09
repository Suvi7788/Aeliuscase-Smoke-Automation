const { test } = require("@playwright/test");
const taskData = require("../data/taskData.json");
const { Menu } = require("../pages/Menu");
const { TaskForm } = require("../pages/components/TaskForm");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");
const { FirmTaskListPage } = require("../pages/FirmTaskListPage");
const { FirmDashboardPage } = require("../pages/FirmDashboardPage");
const { CaseTaskListPage } = require("../pages/CaseTaskListPage");
const { CasePage } = require("../pages/CasePage");
const { caseListOptions } = require("../config/caseListOptions");
const { CaseOverviewPage } = require("../pages/CaseOverviewPage");
const { CaseActivitySection } = require("../pages/case/CaseActivitySection");

// Clearly identifiable, unique subject AND description per run/entry point (the app shows a 'Duplicate Task'
// confirmation when the description matches an existing task). Keeps the 'Test Automation Task - ...' prefixes
// used by the View Task tests. Assignee is the automation account only (taskData.AssigneeValue).
const uniqueTask = (entryPoint) => {
    const tag = `[${entryPoint}] ${new Date().toISOString()}`;
    return { subject: `${taskData.Subject} ${tag}`, description: `${taskData.Description} ${tag}` };
};

test.describe('Create Task From Firm Dashboard', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/dashboard');
    });
    test('Create Task From Firm Dashboard', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        const taskForm = new TaskForm(page);
        await firmDashboardPage.openTaskForm();
        const { subject, description } = uniqueTask('Firm Dashboard');
        await taskForm.fillTaskForm(taskData.caseNo, subject, taskData.Assignee, description);
        await taskForm.saveNewTask();
        await firmDashboardPage.verifyMessageAndTaskCreation();
        // Dashboard tile lists today's tasks only (due date is +5 days): confirm via Tasks Inbox search
        await new Menu(page).navigate("task", "tasksInbox");
        await new FirmTaskListPage(page).searchTask(subject);
        await taskForm.verifyTaskListed(subject);
    })

    test('Create Task From Firm Task List', async ({ page }) => {
        const menu = new Menu(page);
        const firmTaskListPage = new FirmTaskListPage(page);
        const taskForm = new TaskForm(page);
        await menu.navigate("task", "tasksInbox");
        await firmTaskListPage.openTaskForm();
        const { subject, description } = uniqueTask('Firm Task List');
        await taskForm.fillTaskForm(taskData.caseNo, subject, taskData.Assignee, description);
        await taskForm.saveNewTask();
        await firmTaskListPage.verifyTaskCreation();
        await firmTaskListPage.searchTask(subject);
        await taskForm.verifyTaskListed(subject);
    })

    test('Create Task From Case Dashboard', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        const taskForm = new TaskForm(page);
        await menu.searchForCase(taskData.caseNo);
        await caseDashboardSection.openTaskForm();
        const { subject, description } = uniqueTask('Case Dashboard');
        await taskForm.fillTaskForm(taskData.caseNo, subject, taskData.Assignee, description);
        await taskForm.saveNewTask();
        await caseDashboardSection.verifyRecordCreation();
        await taskForm.verifyTaskListed(subject);
    })

    test('Create Task From Case Task List @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseTaskListPage = new CaseTaskListPage(page);
        const taskForm = new TaskForm(page);
        await menu.searchForCase(taskData.caseNo);
        const caseOverview = new CaseOverviewPage(page);
        await caseOverview.caseTabs.open('tasks');
        await caseTaskListPage.openTaskForm();
        const { subject, description } = uniqueTask('Case Task List');
        await taskForm.fillTaskForm(taskData.caseNo, subject, taskData.Assignee, description);
        await taskForm.saveNewTask();
        await caseTaskListPage.verifyTaskCreation();
        await taskForm.verifyTaskListed(subject);
    })

    test('Create Task From Case List', async ({ page }) => {
        const taskForm = new TaskForm(page);
        const casePage = new CasePage(page);
        const menu = new Menu(page);
        await menu.navigate("case", "recentCases");
        // Target the automation case explicitly (previously used whichever case was listed first)
        await casePage.openCaseListOptionFor(taskData.caseNo, caseListOptions.addTask);
        const { subject, description } = uniqueTask('Case List');
        await taskForm.fillTaskForm(taskData.caseNo, subject, taskData.Assignee, description);
        await taskForm.saveNewTask();
        await casePage.verifyRecordCreation();
    })


    test('Create Task From Case Activity', async ({ page }) => {
        const taskForm = new TaskForm(page);
        const caseActivitySection = new CaseActivitySection(page);
        const menu = new Menu(page);
        await menu.searchForCase(taskData.caseNo);
        const caseOverview = new CaseOverviewPage(page);
        await caseOverview.caseTabs.open('activity');
        await caseActivitySection.openAddTaskForm();
        const { subject, description } = uniqueTask('Case Activity');
        await taskForm.fillTaskForm(taskData.caseNo, subject, taskData.Assignee, description);
        await taskForm.saveNewTask();
        await caseActivitySection.verifyRecordCreation();
    })
})