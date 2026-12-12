const { eventList } = require('./components/RecordList');
const { EventForm } = require("./components/EventForm");
const { expect } = require("@playwright/test");
const { BasePage } = require('./BasePage');
const endpoints = require('../config/endpoints');
const routes = require('../config/routes');

class FirmEventListPage extends BasePage {
    constructor(page) {
        super(page)
        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        // The firm list (grouped by date) renders only part of its rows: it is scrolled until the record appears
        this.eventList = eventList(page, {
            scrollArea: page.locator('div').filter({ has: page.getByRole('columnheader', { name: 'Entered By' }) }).first(),
        });
        this.eventForm = new EventForm(page);

        const addEventBtn = "//button[@ptooltip='Create Event']";
        this.AddEventBtn = page.locator(addEventBtn);
        this.deleteConfirmationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
    }
    async openEventForm() {
        // await this.waitForAPIResponse(endpoints.firmEventList);
        await this.AddEventBtn.click();
    }

    async createFirmEventListEvent(caseNo, Subject, Assignee, Description) {
        await this.openEventForm();
        await this.eventForm.fillEventForm(caseNo, Subject, Assignee, Description);
        await this.eventForm.saveNewEvent();
        await this.verifyEventCreation();
    }

    async verifyEventCreation() {
        // await this.waitForAPIResponse(endpoints.createEvent);
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event added successfully.' }).first()).toBeVisible();

    }

    async verifyEventInEventList() {
        await this.gotoAndWaitForAPI(routes.eventList, endpoints.firmEventList);
    }

    async verifyEventListNavigation() {
        await expect(this.page).toHaveURL(/\/dashboard\/list-event\//);
    }

    async verifyDeleteEvent() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' }).first()).toBeVisible();
    }



    async verifyEventUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event updated successfully.' })).toBeVisible();
    }
}
module.exports = { FirmEventListPage };
