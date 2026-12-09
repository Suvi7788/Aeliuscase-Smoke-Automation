const { test, expect } = require("@playwright/test");
const { FirmDashboardPage } = require("../../pages/FirmDashboardPage");
const { FirmMessageListPage } = require("../../pages/FirmMessageListPage");
const { FirmTaskListPage } = require("../../pages/FirmTaskListPage");
const routes = require("../../config/routes");
const { uniqueMessage, messageTracker } = require("../utils/messageSetup");

// "Add Task" on a message creates a task (same subject) assigned to the automation account.
// The test checks both records, then deletes the task and the message it created.
const own = messageTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

async function verifyAndRemoveTaskAndMessage(page, message) {
    const messageList = new FirmMessageListPage(page);
    await messageList.expectOwnMessage(message);
    const taskPage = new FirmTaskListPage(page);
    await page.goto(routes.taskList);
    await taskPage.taskList.expectListed(message.subject);
    await expect(taskPage.taskList.row(message.subject)).toContainText('AU');
    await taskPage.taskList.delete(message.subject);
    await messageList.open();
    await messageList.deleteOwnMessage(message.subject);
}

test.describe('Message Tile Save Message As Task', () => {
    // The redesigned dashboard creates phone messages from the top-bar "New Phone Message" icon (Messages tile removed)
    test('Message Tile Save Message As Task', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        const message = own.add(uniqueMessage('Dashboard Task'), { withTask: true });
        await firmDashboardPage.createOwnMessage(message, { withTask: true });
        await verifyAndRemoveTaskAndMessage(page, message);
    })
})

test('Message List Save Message As Task', async ({ page }) => {
    const messageList = new FirmMessageListPage(page);
    await messageList.open();
    const message = own.add(uniqueMessage('List Task'), { withTask: true });
    await messageList.createOwnMessage(message, { withTask: true });
    await verifyAndRemoveTaskAndMessage(page, message);
})
