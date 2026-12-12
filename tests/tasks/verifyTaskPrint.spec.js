const { test, expect } = require('@playwright/test');
const { FirmDashboardPage } = require('../../pages/FirmDashboardPage');
const { PrintPreviewPopup } = require('../../pages/components/PrintPreviewPopup');
const { Menu } = require('../../pages/Menu');
const { FirmTaskListPage } = require('../../pages/FirmTaskListPage');
const { taskTracker, createOwnTask } = require('../utils/taskSetup');

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.describe('Task Tile Print', () => {
    // Saved tasks are removed afterwards (by the ids their own create responses returned)
    const ownTasks = taskTracker();
    test.beforeEach(async ({ page }) => { ownTasks.attach(page); });
    test.afterEach(async ({ page }) => { await ownTasks.cleanup(page); });

    test('Verify Task Tile Print', async ({ page }) => {
       const firmDashboardPage = new FirmDashboardPage(page);
       const printPreviewPopup = new PrintPreviewPopup(page);
       // Own task due today, so the 'This Week' print has a known record (it no longer depends on existing tasks)
       const task = await createOwnTask(page, () => firmDashboardPage.openTaskForm(), 'Print Firm Dashboard', firmDashboardPage.taskList, 0);
       await firmDashboardPage.verifyPrintButtonVisible();
       await firmDashboardPage.openTaskPrintviewPopup();
       await printPreviewPopup.verifyTaskPrintButtonVisible();
       // The print preview (its Close button) lists the own task
       const preview = page.locator('div')
           .filter({ has: page.getByRole('button', { name: 'Close' }) })
           .filter({ hasText: task.subject })
           .last();
       await expect(preview, 'own task is not in the Task Tile print preview').toBeVisible({ timeout: 30000 });
       await printPreviewPopup.clickTaskPrintButton();
    })
})

test.describe('Task List Print', () => {
    test('Verify Task List Print @smoke', async ({ page }) => {
       const menu = new Menu(page);
       await menu.navigate("task", "tasksInbox");
       const firmTaskListPage = new FirmTaskListPage(page);
       const printPreviewPopup = new PrintPreviewPopup(page);
       await firmTaskListPage.navigateToAllTaskList();
       await firmTaskListPage.navigateToPrintOptionDropdown();
       await firmTaskListPage.navigateToPrintOptionThisWeek();
       await printPreviewPopup.verifyTaskPrintButtonVisible();
       await printPreviewPopup.clickTaskPrintButton();
       await printPreviewPopup.verifyTaskDataLoadingToPrint();

    })
})
