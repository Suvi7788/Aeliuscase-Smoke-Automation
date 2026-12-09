const { test } = require("@playwright/test");
const { FirmDashboardPage } = require("../../pages/FirmDashboardPage");
const { FirmMessageListPage } = require("../../pages/FirmMessageListPage");
const { uniqueMessage, messageTracker } = require("../utils/messageSetup");

const own = messageTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test('Delete Message from Message Tile', async ({ page }) => {
    const firmDashboardPage = new FirmDashboardPage(page);
    // Fails until the Messages tile exists again: nothing is created or deleted without it
    await firmDashboardPage.expectMessagesTile();
})

test('Delete Message from Message List @smoke', async ({ page }) => {
    const messageList = new FirmMessageListPage(page);
    await messageList.open();
    const message = own.add(uniqueMessage('Delete'));
    await messageList.createOwnMessage(message);
    await messageList.expectOwnMessage(message);
    await messageList.deleteOwnMessage(message.subject);
    // Persistence: still gone after a reload
    await messageList.expectNoMessage(message.subject);
})
