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

test.describe('Print Message List', () => {
    test('Verify Print Message List @smoke', async ({ page }) => {
        const messageList = new FirmMessageListPage(page);
        await messageList.open();
        const message = own.add(uniqueMessage('Print'));
        await messageList.createOwnMessage(message);
        await messageList.expectOwnMessage(message);
        // Print preview of the own message shows its subject and details, ready to print
        await messageList.printOwnMessage(message);
        await messageList.open();
        await messageList.deleteOwnMessage(message.subject);
    })
})

test.describe('Message Tile Print', () => {
    // The Messages tile is the dashboard mail tile with its 'Email Inbox' switch off (restored afterwards)
    test('Verify Message Tile Print', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        try {
            await firmDashboardPage.showMessagesTile();
            await firmDashboardPage.expectMessagesTilePrint();
        } finally {
            await firmDashboardPage.restoreEmailInboxView();
        }
    })
})
