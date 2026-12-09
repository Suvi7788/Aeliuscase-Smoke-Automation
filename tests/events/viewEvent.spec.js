const { test } = require("@playwright/test");
const { FirmDashboardPage } = require("../../pages/FirmDashboardPage");
const { CaseDashboardSection } = require("../../pages/case/CaseDashboardSection");
const { Menu } = require("../../pages/Menu");
const { FirmEventListPage } = require("../../pages/FirmEventListPage");
const { CaseEventListPage } = require("../../pages/CaseEventListPage");
const { CaseOverviewPage } = require("../../pages/CaseOverviewPage");
const { EventForm } = require("../../pages/components/EventForm");
const caseData = require("../../data/caseData.json");
const eventData = require("../../data/eventData.json");
const { createOwnEvent } = require("../utils/eventSetup");
const { eventTracker } = require("../utils/eventSetup");

// Every event a test saves here is removed afterwards (by the id its own save returned)
const ownEvents = eventTracker();
test.beforeEach(async ({ page }) => { ownEvents.attach(page); });
test.afterEach(async ({ page }) => { await ownEvents.cleanup(page); });

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

// Each test creates its own event (assigned to the automation account) and views only that event
async function viewAndVerify(page, list, event) {
    const eventForm = new EventForm(page);
    await list.openMenuItem(event.description, 'View Event', eventForm.viewPanel(event.subject));
    await eventForm.verifyEventView(event.subject, event.description);
}

test.describe('Event View', () => {
    test('View Firm Dashboard Event', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        // The dashboard events tile lists today's events: scheduled today (0 days)
        const event = await createOwnEvent(e => firmDashboardPage.createFirmDashboardEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description, 0),
            'View Firm Dashboard', firmDashboardPage.eventList);
        await viewAndVerify(page, firmDashboardPage.eventList, event);
    })

    test('View Case Dashboard Event', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        await menu.searchForCase(caseData.caseNo);
        const event = await createOwnEvent(e => caseDashboardSection.createCaseDashboardEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description),
            'View Case Dashboard', caseDashboardSection.eventList);
        await viewAndVerify(page, caseDashboardSection.eventList, event);
    })

    test('View Firm Event List Event @smoke', async ({ page }) => {
        const firmEventListPage = new FirmEventListPage(page);
        const menu = new Menu(page);
        await menu.navigate("calendar", "firmEventList");
        const event = await createOwnEvent(e => firmEventListPage.createFirmEventListEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description),
            'View Firm Event List', firmEventListPage.eventList);
        await viewAndVerify(page, firmEventListPage.eventList, event);
    })

    test('View Case Event List Event', async ({ page }) => {
        const menu = new Menu(page);
        const caseEventListPage = new CaseEventListPage(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(caseData.caseNo);
        await caseOverview.caseTabs.open('calendar');
        const event = await createOwnEvent(e => caseEventListPage.createCaseEventListEvent(eventData.caseNo, e.subject, eventData.Assignee, e.description),
            'View Case Event List', caseEventListPage.eventList);
        await viewAndVerify(page, caseEventListPage.eventList, event);
    })
})
