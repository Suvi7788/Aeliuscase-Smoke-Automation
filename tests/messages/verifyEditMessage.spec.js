const { test } = require('@playwright/test');
const { FirmMessageListPage } = require('../../pages/FirmMessageListPage');
const messageData = require('../../data/messageData.json');
const { uniqueMessage, messageTracker } = require('../utils/messageSetup');

const own = messageTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Verify Edit Message', () => {
    test('Verify Edit Message @smoke', async ({ page }) => {
        const messageList = new FirmMessageListPage(page);
        await messageList.open();
        const message = own.add(uniqueMessage('Edit'));
        await messageList.createOwnMessage(message);
        await messageList.expectOwnMessage(message);
        const updated = { ...message, details: `${message.details} ${messageData.updatedSuffix}` };
        await messageList.editOwnMessage(message, updated.details);
        // Persistence: the new details are shown after a reload
        await messageList.expectOwnMessage(updated);
        await messageList.deleteOwnMessage(message.subject);
    });
});
