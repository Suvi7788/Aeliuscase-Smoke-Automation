const { test, expect } = require('@playwright/test');
const { FirmDashboardPage } = require('../../pages/FirmDashboardPage');
const { PrintPreviewPopup } = require('../../pages/components/PrintPreviewPopup');
const { Menu } = require('../../pages/Menu');
const { FirmTaskListPage } = require('../../pages/FirmTaskListPage');
const eventData = require('../../data/eventData.json');
const { eventTracker, createOwnEvent } = require('../utils/eventSetup');

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.describe('Event Tile Print', () => {
    // Saved events are removed afterwards (by the ids their own create responses returned)
    const ownEvents = eventTracker();
    test.beforeEach(async ({ page }) => { ownEvents.attach(page); });
    test.afterEach(async ({ page }) => { await ownEvents.cleanup(page); });

    test('Verify Event Tile Print', async ({ page }) => {
       const firmDashboardPage = new FirmDashboardPage(page);
       const printPreviewPopup = new PrintPreviewPopup(page);
       // Own event today, so the 'This Week' print has a known record (it no longer depends on existing events)
       const event = await createOwnEvent(e => firmDashboardPage.createFirmDashboardEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description, 0),
           'Print Firm Dashboard', firmDashboardPage.eventList);
       await firmDashboardPage.verifyPrintButtonVisible();
       await firmDashboardPage.openEventPrintviewPopup();
       await printPreviewPopup.verifyEventPrintButtonVisible();
       // The 'Events' print preview (its date range From/To and Close) lists the own event
       const preview = page.locator('div')
           .filter({ has: page.getByRole('button', { name: 'Close' }) })
           .filter({ has: page.getByText('From', { exact: true }) })
           .last();
       await expect(preview).toContainText(`Subject : ${event.subject}`, { timeout: 30000 });
       await printPreviewPopup.clickEventPrintButton();
    })
})

test.describe('Event List Print', () => {
    test('Verify Event List Print @smoke', async ({ page }) => {
       const printPreviewPopup = new PrintPreviewPopup(page);
       const firmTaskListPage = new FirmTaskListPage(page);
       const menu = new Menu(page);
       await menu.navigate("calendar", "firmEventList");
       await firmTaskListPage.navigateToTaskPrintOptionDropdown();
       await firmTaskListPage.navigateToPrintOptionThisWeek();
       await printPreviewPopup.verifyTaskPrintButtonVisible();
       await printPreviewPopup.clickTaskPrintButton();
       await printPreviewPopup.verifyTaskDataLoadingToPrint();

       

       
    })
})



