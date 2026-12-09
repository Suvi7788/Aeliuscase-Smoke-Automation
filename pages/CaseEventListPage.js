const { eventList } = require('./components/RecordList');
const { EventForm } = require("./components/EventForm");
const { expect } = require("@playwright/test");
const { BasePage } = require('./BasePage');
const endpoints = require('../config/endpoints');
const routes = require('../config/routes');

class CaseEventListPage extends BasePage {
    constructor(page) {
        super(page);
        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        this.eventList = eventList(page);
        this.eventForm = new EventForm(page);

        const addEventBtn = "//button[@ptooltip='Create Event']";
        this.AddEventBtn = page.locator(addEventBtn);
        this.deleteConfirmationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
    }
    async openEventForm() {
        // (removed wait for the event-list API: it often completed before the wait started and then timed out)
        await this.AddEventBtn.click();
    }

    async createCaseEventListEvent(caseNo, Subject, Assignee, Description) {
        await this.openEventForm();
        await this.eventForm.fillEventForm(caseNo, Subject, Assignee, Description);
        await this.eventForm.saveNewEvent();
        await this.verifyEventCreation();
    }

    async verifyEventCreation() {
        // await this.waitForAPIResponse(endpoints.createEvent);
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event added successfully.' })).toBeVisible();

    }

    async verifyEventInCaseEventList(caseId) {
        await this.gotoAndWaitForAPI(routes.caseEventList(caseId), endpoints.caseEventList);
    }


    async verifyDeleteEvent() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }




    async verifyEventUpdate(){
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event updated successfully.' })).toBeVisible();
    }
}
module.exports = { CaseEventListPage };
