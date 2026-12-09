const { taskList, eventList } = require('../components/RecordList');
const { expect } = require('@playwright/test');
const { EventForm } = require("../components/EventForm");
const { BasePage } = require('../BasePage');
const endpoints = require('../../config/endpoints');
const routes = require('../../config/routes');
const { CaseTabs } = require('./CaseTabs');
const { NoteList } = require('../components/NoteList');


class CaseDashboardSection extends BasePage {
    constructor(page) {
        super(page)
        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        // Case Tasks tile: virtual-scroll table without search, newest tasks rendered last
        this.taskList = taskList(page, {
            scrollArea: page.locator('div').filter({ has: page.getByText('Case Tasks (') }).filter({ has: page.getByRole('table') }).last(),
        });
        this.eventList = eventList(page, {
            scrollArea: page.locator('div').filter({ has: page.getByText('Upcoming Events (') }).filter({ has: page.getByRole('table') }).last(),
        });
        this.container = this.page.getByText('Case Number: |');
        this.AddEventBtn = this.page.locator('button[ptooltip="Create New Event"]');
        this.AddTaskBtn = this.page.locator('button[ptooltip="Create New Task"]');
        this.AddNoteBtn = this.page.locator('button[ptooltip="New Note"]');
        this.AddQuickNoteBtn = this.page.locator('span.p-button-icon.pi.pi-plus-circle');
        // Applicant card 'Note' button (tooltip 'Click to compose a new note'); the old class chain now hits 'Related Cases'
        this.AddApplicantPartyNoteBtn = page.locator('div')
            .filter({ has: page.getByText('Applicant', { exact: true }) })
            .filter({ has: page.getByRole('button', { name: 'Note', exact: true }) })
            .last()
            .getByRole('button', { name: 'Note', exact: true });
        this.eventForm = new EventForm(page);
        this.taskSubject = page.getByText('Test Automation Task - Subject').first();
        this.caseNumber = this.page.locator(':text-is("Case Number: AE00147 |")');
        this.editPartyButton = page.getByText('Edit', { exact: true });
        this.addPartyButton = page.locator('button[ptooltip="Add a new party"]');
        this.deleteConfermationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
        this.taskDeleteBtn = page.locator("//button[@ptooltip='Delete Task']").first();
        this.taskSectionTitle = page.getByText('Case Tasks (');
        this.eventSectionTitle = page.getByText('Upcoming Events (');
        this.noteSectionTitle = page.getByText('Notes (');
        this.deleteEventBtn = page.locator("//button[@ptooltip='Delete Event']").first();
        this.deleteConfirmationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
        this.eventOptions = page.locator("//button[@ptooltip='Options']").first();
        this.viewEventBtn = page.getByText('View Event', { exact: true }).first();
        this.editEventBtn = page.getByText('Edit Event', { exact: true }).first();
        this.eventSubject = page.getByText('Subject', { exact: true });
        this.noteOptions = this.page.locator("//button[@ptooltip='Options']").first();
        this.noteViewBtn = this.page.getByText('View Note', { exact: true }).first();
        this.noteEditBtn = this.page.getByText('Edit Note', { exact: true }).first();
        this.noteDeleteBtn = this.page.locator("//button[@ptooltip='Delete Note']").first();
        this.deleteNoteConfirmButton = this.page.getByRole('button', { name: 'Proceed' });
        this.caseTabs = new CaseTabs(page);
        this.noteList = new NoteList(page, page.getByRole('textbox', { name: 'Search Notes' }));
    }

    //!!!!!NEED TO GET CSS ID TO VERIFY
    async verifyNavigationToCase() {
        // await expect(this.caseNumber).toBeVisible();
        await expect(this.page).toHaveURL(/\/dashboard\/case-overview\//);

    }

    //Open Event Form From Case Dashboard
    async openEventForm() {
        // (removed wait for the event-list API: it often completed before the wait started and then timed out)
        await this.AddEventBtn.click();
    }

    async createCaseDashboardEvent(caseNo, Subject, Assignee, Description) {
        await this.openEventForm();
        await this.eventForm.fillEventForm(caseNo, Subject, Assignee, Description);
        await this.eventForm.saveNewEvent();
        await this.verifyEventCreation();
    }

    async verifyEventCreation() {
        // Create API status is asserted in EventForm.saveNewEvent(); waiting for it here raced with the response
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event added successfully.' })).toBeVisible();
        await expect(this.page).toHaveURL(/case-overview/);

    }


    async verifyTilesLoadsInCaseDashboard(caseId, apiUrl) {
        await this.gotoAndWaitForAPI(routes.caseDashboard(caseId), apiUrl);
    }

    //Open Task Form From Case Dashboard
    async openTaskForm() {
        // await this.waitForAPIResponse(endpoints.getCaseDashboardTaskList);
        await this.AddTaskBtn.click();
    }

    //Verify Task/Note Creation
    async verifyRecordCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async openNoteForm() {
        await this.AddNoteBtn.click();
    }

    async openQuickNoteForm() {
        await this.AddQuickNoteBtn.click();
    }

    async openPartyNoteForm() {
        await this.AddApplicantPartyNoteBtn.click();
    }

    async viewAddedTask() {
        await this.taskSubject.click();
    }

    async verifyRecordUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
    }
    async openCreatedParty(partyType) {
        this.partyType = partyType;
        await this.page.getByText(partyType).first().click();
    }
    async navigateToEditParty() {
        await this.editPartyButton.click();
    }
    async verifyPartyUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${this.partyType} party was successfully update` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }

    async verifyEmployerApplicantUpdate(party) {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${party} successfully update` })).toBeVisible();
    }

    async deleteTask() {
        await expect(this.taskDeleteBtn)
            .toBeVisible();
        await this.taskDeleteBtn.click();
        await this.deleteConfermationMsg.click();
    }

    async verifyDeleteTask() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }


    async navigateToTaskList() {
        await this.taskSectionTitle.click();
    }

    async navigateToEventList() {
        // At 1280px the tile's 'Type' filter overlaps the centre of the header text; click its start as a user would
        await this.eventSectionTitle.click({ position: { x: 10, y: 5 } });
    }
    async navigateToNoteList() {
        await this.noteSectionTitle.click();
    }

    async deleteEvent() {
        await expect(this.deleteEventBtn)
            .toBeVisible();
        await this.deleteEventBtn.click();
        await this.deleteConfirmationMsg.click();
    }

    async verifyDeleteEvent() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }

    async viewEvent() {
        await this.eventOptions.click();
        await this.viewEventBtn.click();
    }

    async verifyEventView() {
        await expect(this.eventSubject).toBeVisible();
    }

    async editEvent() {
        await this.eventOptions.click();
        await this.editEventBtn.click();
    }
    async verifyEventUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event updated successfully.' })).toBeVisible();
    }

    // Act on the note identified by its unique text (previously the first note on the page)
    async viewNote(noteText) {
        await this.noteList.view(noteText);
    }


    async navigateToEditNote(noteText) {
        await this.noteList.edit(noteText);
    }

    async verifyEditNote() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
    }

    async deleteNote(noteText) {
        await this.noteList.delete(noteText);
    }

    async verifyDeleteNote(noteText) {
        await this.noteList.expectNotListed(noteText);
    }

    async verifyNegotiationNoteDeleted() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Negotiation Note Deleted successfully!' })).toBeVisible();
    }

    async verifyNoteView() {
        await expect(this.noteSubject).toBeVisible();
    }

    async editNote(updatedDescription) {
        await this.Description.fill(updatedDescription + Date.now());
    }
}
module.exports = { CaseDashboardSection };
