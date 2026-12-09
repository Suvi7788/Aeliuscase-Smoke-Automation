const { test } = require("@playwright/test");
const { FirmDashboardPage } = require("../../pages/FirmDashboardPage");
const { CaseDashboardSection } = require("../../pages/case/CaseDashboardSection");
const { Menu } = require("../../pages/Menu");
const { FirmEventListPage } = require("../../pages/FirmEventListPage");
const { CaseEventListPage } = require("../../pages/CaseEventListPage");
const { CaseOverviewPage } = require("../../pages/CaseOverviewPage");
const caseData = require("../../data/caseData.json");
const { EventForm } = require("../../pages/components/EventForm");
const eventData = require("../../data/eventData.json");
const { uniqueEvent, createOwnEvent } = require("../utils/eventSetup");
const { eventTracker } = require("../utils/eventSetup");

// Every event a test saves here is removed afterwards (by the id its own save returned)
const ownEvents = eventTracker();
test.beforeEach(async ({ page }) => { ownEvents.attach(page); });
test.afterEach(async ({ page }) => { await ownEvents.cleanup(page); });

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

// Each test creates its own event (assigned to the automation account), edits only that event's description and
// checks the list shows the new description instead of the old one
async function editAndVerify(page, list, listPage, event, label) {
    const eventForm = new EventForm(page);
    const updated = uniqueEvent(label).description;
    await list.openMenuItem(event.description, 'Edit Event', eventForm.editPanel.root);
    await eventForm.editEventDescription(updated, event.description);
    await eventForm.saveEditedEvent();
    await listPage.verifyEventUpdate();
    await list.expectListed(updated);
    await list.expectNotListed(event.description);
}

test.describe('Event Edit', () => {
    test('Edit Firm Dashboard Event', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        // The dashboard events tile lists today's events: scheduled today (0 days)
        const event = await createOwnEvent(e => firmDashboardPage.createFirmDashboardEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description, 0),
            'Edit Firm Dashboard', firmDashboardPage.eventList);
        await editAndVerify(page, firmDashboardPage.eventList, firmDashboardPage, event, 'Edited Firm Dashboard');
    })

    test('Edit Case Dashboard Event', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        await menu.searchForCase(caseData.caseNo);
        const event = await createOwnEvent(e => caseDashboardSection.createCaseDashboardEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description),
            'Edit Case Dashboard', caseDashboardSection.eventList);
        await editAndVerify(page, caseDashboardSection.eventList, caseDashboardSection, event, 'Edited Case Dashboard');
    })

    test('Edit Firm Event List Event', async ({ page }) => {
        const firmEventListPage = new FirmEventListPage(page);
        const menu = new Menu(page);
        await menu.navigate("calendar", "firmEventList");
        const event = await createOwnEvent(e => firmEventListPage.createFirmEventListEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description),
            'Edit Firm Event List', firmEventListPage.eventList);
        await editAndVerify(page, firmEventListPage.eventList, firmEventListPage, event, 'Edited Firm Event List');
    })

    test('Edit Case Event List Event @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseEventListPage = new CaseEventListPage(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(caseData.caseNo);
        await caseOverview.caseTabs.open('calendar');
        const event = await createOwnEvent(e => caseEventListPage.createCaseEventListEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description),
            'Edit Case Event List', caseEventListPage.eventList);
        await editAndVerify(page, caseEventListPage.eventList, caseEventListPage, event, 'Edited Case Event List');
    })
})
