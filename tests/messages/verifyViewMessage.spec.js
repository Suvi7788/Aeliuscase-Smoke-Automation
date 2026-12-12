const { test } = require('@playwright/test');
const { FirmMessageListPage } = require('../../pages/FirmMessageListPage');
const { uniqueMessage, messageTracker } = require('../utils/messageSetup');

const own = messageTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Verify View Message', () => {
    test('Verify View Message', async ({ page }) => {
        const messageList = new FirmMessageListPage(page);
        await messageList.open();
        const message = own.add(uniqueMessage('View'));
        await messageList.createOwnMessage(message);
        await messageList.expectOwnMessage(message);
        await messageList.viewOwnMessage(message);
        await messageList.open();
        await messageList.deleteOwnMessage(message.subject);
    });
});
