const { taskList, eventList } = require('./components/RecordList');
const { EventForm } = require("./components/EventForm");
const { expect } = require('@playwright/test');
const { CaseCreationPage } = require("./CaseCreationPage");
const { MessageForm } = require("./components/MessageForm");
const { BasePage } = require('./BasePage');
const endpoints = require('../config/endpoints');
const routes = require('../config/routes');

class FirmDashboardPage extends BasePage {
    constructor(page) {
        super(page)
        const addEventBtn = "//span[@ptooltip='Create New Event']";
        const createCaseBtn = "//button[@ptooltip='Open a Case']";
        const addMessageBtn = "//button[@ptooltip='Create New Message']";
        const messageButton = "//tr[td[contains(., 'Normal') or contains(., 'High') or contains(., 'Low')]]//td[2]//button";
        const messageOption = "//tbody/tr[4]/td[2]/div[1]/div[1]/button[1]/span[1]";
        const viewMessageBtn = "//span[normalize-space()='View Message']";
        const viewMessageTitle = "div[class='p-toolbar-group-start'] span[class='header-title']"
        const editMessageBtn = "//span[normalize-space()='Edit Message']";
        const deleteMessageBtn = "//button[@ptooltip='Delete Message']//span[@class='p-button-icon pi pi-trash']";
        const deleteConfermationMsg = "//span[normalize-space()='Proceed']";


        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        this.taskList = taskList(page, { cards: true });
        this.eventList = eventList(page, { cards: true });
        // Redesigned dashboard: 'New Event' quick-action button
        this.AddEventBtn = page.getByRole('button', { name: /New Event/ });
        this.createCaseBtn = page.locator(createCaseBtn);
        this.AddMessageBtn = page.locator(addMessageBtn);
        this.messageButton = this.page.locator(messageButton).first();
        this.messageOption = this.page.locator(messageOption).first();
        this.viewMessageBtn = this.page.locator(viewMessageBtn).first();
        this.viewMessageTitle = this.page.locator(viewMessageTitle).first();
        this.editMessageBtn = this.page.locator(editMessageBtn).first();
        this.deleteMessageBtn = this.page.locator(deleteMessageBtn).first();
        this.deleteConfermationMsg = this.page.locator(deleteConfermationMsg).first();
        // Redesigned dashboard: each tile has a "Print" dropdown (PrimeNG combobox) scoped to its tile header
        // Legacy message-tile print icon (Messages tile no longer on the UAT dashboard; kept for printMessage.spec)
        this.msgPrintBtn = page.locator("//span[i[contains(@class,'pi-print')]]").first();
        this.taskPrintBtn = this.tilePrintDropdown('Upcoming Tasks (');
        this.eventPrintBtn = this.tilePrintDropdown('Upcoming Events (');
        this.printPeriodOption = page.getByRole('option', { name: 'This Week', exact: true });



        this.eventForm = new EventForm(page);
        this.caseCreationPage = new CaseCreationPage(page);
        this.messageForm = new MessageForm(page);

        // tasks
        // Redesigned dashboard: 'New Task' quick-action button (old 'Create New Task' tooltip button removed)
        this.AddTaskBtn = page.getByRole('button', { name: /New Task/ });
        this.taskSubject = page.getByText('Test Automation Task - Subject').first();
        this.eventRow = page.locator('td').filter({ hasText: /Normal|High|Low/ }).first();

        //  event list verification selectors
        this.eventRow = page.locator('td').filter({ hasText: /Normal|High|Low/ }).first();
        // 'Upcoming Tasks (' also appears in the top menubar; use the tile's own link
        this.taskSectionTitle = page.getByText('View all tasks', { exact: false });
        this.eventSectionTitle = page.getByText('Upcoming Events (');
        this.messageSectionTitle = page.getByText('Messages (');
        this.recentCasesTitle = page.locator('app-cases-dashboard').getByText('Recent Cases');
        this.taskDeleteBtn = page.locator("//button[@ptooltip='Delete Task']").first();
        this.deleteEventBtn = page.locator("//button[@ptooltip='Delete Event']").first();
        this.deleteConfirmationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();
        this.eventOptions = page.locator("//button[@ptooltip='Options']").first();
        this.viewEventBtn = page.getByText('View Event', { exact: true }).first();
        this.editEventBtn = page.getByText('Edit Event', { exact: true }).first();
        this.eventSubject = page.getByText('Subject', { exact: true });

        // recent case tile
        // Recent Cases tile is now a list of "<caseNo> · <client> vs <party>" entries (no table rows)
        this.openCase = page.locator('app-cases-dashboard').getByText(/^\s*\S+ · .+ vs /).first();

    }

    async openEventForm() {
        await this.AddEventBtn.click();
    }

    async createFirmDashboardEvent(caseNo, Subject, Assignee, Description, daysFromNow = 1) {
        // await this.page.waitForSelector(this.AddEventBtn);
        await this.openEventForm();
        await this.eventForm.fillEventForm(caseNo, Subject, Assignee, Description, daysFromNow);
        await this.eventForm.saveNewEvent();
        await this.verifyEventCreation();
    }




    async verifyEventCreation() {
        // await this.waitForAPIResponse(endpoints.createEvent);
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Event added successfully.' })).toBeVisible();


    }



    // Innermost container holding both the tile header and its Print dropdown
    tilePrintDropdown(tileTitle) {
        return this.page.locator('div')
            .filter({ has: this.page.getByText(tileTitle) })
            .filter({ has: this.page.getByRole('combobox', { name: 'Print' }) })
            .last()
            .getByRole('combobox', { name: 'Print' });
    }

    async openCaseForm() {
        await this.createCaseBtn.click();
    }

    //Open Message Form
    async openMessageForm() {
        await this.AddMessageBtn.click();
    }

    //Create Firm Dashboard Message
    async createFirmDashboardMessage(caseNo, user, Details) {
        await this.openMessageForm();
        await this.messageForm.fillMessageForm(caseNo, user, Details);
        await this.messageForm.submitMessageForm();
    }

    //Verify Message and Task Creation
    async verifyMessageAndTaskCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async verifyTilesLoads(apiUrl) {
        await this.gotoAndWaitForAPI(routes.dashboard, apiUrl);
    }

    async verifyCaseInTileList() {
        await this.gotoAndWaitForAPI(routes.dashboard, endpoints.dashboardRecentCaseList);
    }

    async verifyMessageListLoads() {

        await this.gotoAndWaitForAPI(routes.dashboard, endpoints.getMessageTile);




        // Wait for message to appear in tile
        //await this.page.waitForTimeout(2000); // Allow time for refresh



        // Look for the message details in the tile
        // Adjust selector based on your actual HTML structure
        //await expect(this.messageButton).toBeVisible();

        console.log('✓ Message list loaded successfully in Message tile');
    }

    async verifyViewMessage() {

        await this.messageOption.click();
        await this.viewMessageBtn.click();
        await expect(this.viewMessageTitle).toBeVisible();
    }

    async openEditMessageForm() {
        await this.messageOption.click();
        await this.editMessageBtn.click();
    }
    // Tasks
    async openTaskForm() {
        await this.AddTaskBtn.click();
    }

    //Verify Print Button
    async verifyPrintButtonVisible() {
        await expect(this.taskPrintBtn).toBeVisible();
        await expect(this.eventPrintBtn).toBeVisible();
    }
    //Message Print
    async openMsgPrintviewPopup() {
        await this.msgPrintBtn.click();
    }


    async viewAddedTask() {
        await this.taskSubject.click();
    }

    async verifyRecordUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully updated' })).toBeVisible();
    }

    async navigateToTaskList() {
        await this.taskSectionTitle.click();
    }

    async navigateToEventList() {
        await this.eventSectionTitle.click();
    }

    async navigateToMessageList() {
        await this.messageSectionTitle.click();
    }
    async navigateToCaseList() {
        await this.recentCasesTitle.click();
    }

    async deleteMessage() {
        if (!await this.deleteMessageBtn.isVisible({ timeout: 3000 })) {
            throw new Error('Pre-condition failed: Test message not found');
        }
        await this.deleteMessageBtn.click();
        await this.deleteConfermationMsg.click();
    }

    async verifyDeleteMessage() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }

    async openEventPrintviewPopup() {
        await this.eventPrintBtn.click();
        await this.printPeriodOption.click();
    }

    async openTaskPrintviewPopup() {
        await this.taskPrintBtn.click();
        await this.printPeriodOption.click();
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

    async deleteEvent() {
        await expect(this.deleteEventBtn)
            .toBeVisible();
        await this.deleteEventBtn.click();
        await this.deleteConfirmationMsg.click();
    }

    async verifyDeleteEvent() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' }).first()).toBeVisible();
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

    async navigateToACase() {
        await this.openCase.click();
    }

    async verifyCaseNavigation() {
        await expect(this.page).toHaveURL(/\/dashboard\/case-overview\/\d+$/);
    }

}
module.exports = { FirmDashboardPage };
