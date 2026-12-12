const { test } = require("@playwright/test");
const { FirmDashboardPage } = require("../pages/FirmDashboardPage");
const { CaseDashboardSection } = require("../pages/case/CaseDashboardSection");
const eventData = require("../data/eventData.json");
const { Menu } = require("../pages/Menu");
const { FirmEventListPage } = require("../pages/FirmEventListPage");
const { CaseEventListPage } = require("../pages/CaseEventListPage");
const { CaseOverviewPage } = require("../pages/CaseOverviewPage");
const { EventForm } = require("../pages/components/EventForm");
const { CasePage } = require("../pages/CasePage");
const { caseListOptions } = require("../config/caseListOptions");
const { CaseActivitySection } = require("../pages/case/CaseActivitySection");
const { eventTracker } = require("./utils/eventSetup");

// Every event a test saves here is removed afterwards (by the id its own save returned)
const ownEvents = eventTracker();
test.beforeEach(async ({ page }) => { ownEvents.attach(page); });
test.afterEach(async ({ page }) => { await ownEvents.cleanup(page); });

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});


// Clearly identifiable, unique subject and description per run/entry point. Assignee is the automation
// account only (eventData.AssigneeValue); events are scheduled 1 day ahead.
// Event subject rules (UAT): max 80 characters, no '[', ']' or '_' (Save silently does nothing otherwise).
const uniqueEvent = (entryPoint) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261209064327123
    const tag = `- ${entryPoint} - ${stamp}`;
    return { subject: `${eventData.Subject} ${tag}`, description: `${eventData.Description} ${tag}` };
};

test.describe('Event Creation', () => {
    test('Create Firm Dashboard Event', async ({ page }) => {
        const firmDashboardPage = new FirmDashboardPage(page);
        const { subject, description } = uniqueEvent('Firm Dashboard');
        await firmDashboardPage.createFirmDashboardEvent(eventData.caseNo, subject, eventData.Assignee, description);
        // The Upcoming Events tile shows a scrolling card list (54+ events): locate the own event's card in it
        await firmDashboardPage.eventList.expectListed(description);
    })

    test('Create Case Dashboard Event', async ({ page }) => {
        const menu = new Menu(page);
        const caseDashboardSection = new CaseDashboardSection(page);
        await menu.searchForCase(eventData.caseNo);
        const eventForm = new EventForm(page);
        const { subject, description } = uniqueEvent('Case Dashboard');
        await caseDashboardSection.createCaseDashboardEvent(eventData.caseNo, subject, eventData.Assignee, description);
        // The Upcoming Events tile renders the event's details row (description), not the full subject
        await eventForm.verifyEventListed(description);
    })

    test('Create Firm Event List Event', async ({ page }) => {
        const firmEventListPage = new FirmEventListPage(page);
        const menu = new Menu(page);
        await menu.navigate("calendar","firmEventList");
        const { subject, description } = uniqueEvent('Firm Event List');
        await firmEventListPage.createFirmEventListEvent(eventData.caseNo, subject, eventData.Assignee, description);
        // The firm list (grouped by date) renders only part of its rows: search + scroll until the own event appears
        await firmEventListPage.eventList.expectListed(description);
    })


    test('Create Case Event List Event @smoke', async ({ page }) => {
        const menu = new Menu(page);
        const caseEventListPage = new CaseEventListPage(page);
        const caseOverview = new CaseOverviewPage(page);
        await menu.searchForCase(eventData.caseNo);
        await caseOverview.caseTabs.open('calendar');

        const eventForm = new EventForm(page);
        const { subject, description } = uniqueEvent('Case Event List');
        await caseEventListPage.createCaseEventListEvent(eventData.caseNo, subject, eventData.Assignee, description);
        await eventForm.verifyEventListed(subject);
    })

test('Create Event From Case List', async ({ page }) => {
    const eventForm = new EventForm(page);
    const casePage = new CasePage(page);
    const menu = new Menu(page);
    await menu.navigate("case","recentCases");
    // Target the automation case explicitly (previously used whichever case was listed first)
    await casePage.openCaseListOptionFor(eventData.caseNo, caseListOptions.addEvent);
    const { subject, description } = uniqueEvent('Case List');
    await eventForm.fillEventForm(eventData.caseNo, subject, eventData.Assignee, description);
    await eventForm.saveNewEvent();
    await casePage.verifyEventCreation();
})

 test('Create Event From Case Activity', async ({ page }) => {
        const eventForm = new EventForm(page);
        const caseActivitySection = new CaseActivitySection(page);
        const menu = new Menu(page);
        await menu.searchForCase(eventData.caseNo);
        const caseOverview = new CaseOverviewPage(page);
        await caseOverview.caseTabs.open('activity');
        await caseActivitySection.openAddEventForm();
        const { subject, description } = uniqueEvent('Case Activity');
        await eventForm.fillEventForm(eventData.caseNo, subject, eventData.Assignee, description);
        await eventForm.saveNewEvent();
        // Activity tab lists audit entries: rely on API status + panel closed + toast
        await caseActivitySection.verifyEventCreation();
    })

})
