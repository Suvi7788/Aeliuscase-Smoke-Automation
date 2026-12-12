const { test } = require("@playwright/test");
const { FirmDashboardPage } = require("../pages/FirmDashboardPage");
const { FirmMessageListPage } = require("../pages/FirmMessageListPage");
const { MessageForm } = require("../pages/components/MessageForm");
const { CasePage } = require("../pages/CasePage");
const { Menu } = require("../pages/Menu");
const { caseListOptions } = require("../config/caseListOptions");
const messageData = require("../data/messageData.json");
const { uniqueMessage, messageTracker } = require("./utils/messageSetup");

// Every test creates its own uniquely labelled message (automation case, addressed to the automation account),
// verifies it after a reload, then deletes only that message.
const own = messageTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

test.describe('Firm Dashboard message Creation', () => {
    // The redesigned dashboard creates phone messages from the top-bar "New Phone Message" icon (Messages tile removed)
    test('Create Firm Dashboard message', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        const message = own.add(uniqueMessage('Dashboard'));
        await firmDashboardPage.createOwnMessage(message);
        const messageList = new FirmMessageListPage(page);
        await messageList.expectOwnMessage(message);
        await messageList.deleteOwnMessage(message.subject);
    })
})

test.describe('Firm Message List message Creation', () => {
    test('Create Firm Message List message @smoke', async ({ page }) => {
        const messageList = new FirmMessageListPage(page);
        await messageList.open();
        const message = own.add(uniqueMessage('Message List'));
        await messageList.createOwnMessage(message);
        await messageList.expectOwnMessage(message);
        await messageList.deleteOwnMessage(message.subject);
    })
})

//Create Message From Case List(Cases→Recent Cases→case options→Add Phone message)
test('Create Message From Case List((Cases→Recent Cases→case options→Add Phone message))', async ({ page }) => {
    const messageForm = new MessageForm(page);
    const casePage = new CasePage(page);
    const menu = new Menu(page);
    await menu.navigate("case", "recentCases");
    // Target the automation case explicitly (previously used whichever case was listed first)
    await casePage.openCaseListOptionFor(messageData.caseNo, caseListOptions.addPhoneMessage);
    const message = own.add(uniqueMessage('Case List'));
    await messageForm.fillMessage(message);
    await messageForm.saveNew();
    const messageList = new FirmMessageListPage(page);
    await messageList.expectOwnMessage(message);
    await messageList.deleteOwnMessage(message.subject);
})
