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


        this.page = page;
        // Records are always located by their unique text (never the first row on the page)
        this.taskList = taskList(page, { cards: true });
        this.eventList = eventList(page, { cards: true });
        // Redesigned dashboard: 'New Event' quick-action button
        this.AddEventBtn = page.getByRole('button', { name: /New Event/ });
        this.createCaseBtn = page.locator('[ptooltip="Create Case"]');
        // Redesigned dashboard: the Messages tile was removed; new phone messages are created from the top-bar icon
        this.newPhoneMessageIcon = page.locator('i[ptooltip="New Phone Message"]');
        this.messagesTileTitle = page.getByText(/^\s*Messages \(\d+\)\s*$/);
        // The mail tile doubles as the Messages tile: with its 'Email Inbox' switch off it shows 'Messages (n)' (the
        // upcoming phone messages, with 'Create New Message' / 'Delete Message'). Header bar = title + switch.
        this.mailTileHeader = page.locator('div')
            .filter({ has: page.getByText(/Recent Emails \/ Inbox|Internal Inbox|^\s*Messages \(\d+\)/) })
            .filter({ has: page.locator('.p-inputswitch') }).last();
        this.emailInboxSwitch = this.mailTileHeader.getByRole('switch');
        this.switchedToMessages = false;
        // Redesigned dashboard: each tile has a "Print" dropdown (PrimeNG combobox) scoped to its tile header
        this.taskPrintBtn = this.tilePrintDropdown('Upcoming Tasks (');
        this.eventPrintBtn = this.tilePrintDropdown('Upcoming Events (');
        this.printPeriodOption = page.getByRole('option', { name: 'This Week', exact: true });



        this.eventForm = new EventForm(page);
        this.caseCreationPage = new CaseCreationPage(page);
        this.messageForm = new MessageForm(page);

        // tasks
        // Redesigned dashboard: 'New Task' quick-action button (old 'Create New Task' tooltip button removed)
        this.AddTaskBtn = page.getByRole('button', { name: /New Task/ });
        this.eventRow = page.locator('td').filter({ hasText: /Normal|High|Low/ }).first();

        //  event list verification selectors
        this.eventRow = page.locator('td').filter({ hasText: /Normal|High|Low/ }).first();
        // 'Upcoming Tasks (' also appears in the top menubar; use the tile's own link
        this.taskSectionTitle = page.getByText('View all tasks', { exact: false });
        this.eventSectionTitle = page.getByText('Upcoming Events (');
        this.messageSectionTitle = page.getByText('Messages (');
        this.recentCasesTitle = page.locator('app-cases-dashboard').getByText('Recent Cases');
        this.deleteConfirmationMsg = this.page.locator("//span[normalize-space()='Proceed']").first();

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

    // Top-bar "New Phone Message" icon -> New Message panel
    async openMessageForm() {
        await this.newPhoneMessageIcon.click();
        await this.messageForm.expectOpen();
    }

    // Creates a test-owned message (automation case, addressed to the automation account)
    async createOwnMessage(message, { withTask = false } = {}) {
        await this.openMessageForm();
        await this.messageForm.fillMessage(message);
        if (withTask) await this.messageForm.addTask();
        return this.messageForm.saveNew();
    }

    // Switches the mail tile to its Messages view (waits for the upcoming phone messages to load).
    // Call restoreEmailInboxView() afterwards: the switch is the user's dashboard setting.
    async showMessagesTile() {
        await expect(this.mailTileHeader).toBeVisible();
        if (await this.emailInboxSwitch.isChecked()) {
            const loaded = this.page.waitForResponse(r => /\/api\/PhoneCallMessage\/GetUpcomingPhoneCallMessagesDashboard/i.test(r.url()));
            await this.mailTileHeader.locator('.p-inputswitch').click();
            this.switchedToMessages = true;
            const response = await loaded;
            expect(response.ok(), `Messages tile list returned HTTP ${response.status()}`).toBeTruthy();
        }
        await expect(this.messagesTileTitle, 'Messages view of the dashboard mail tile').toBeVisible();
    }

    // Puts the 'Email Inbox' switch back on if this test turned it off (cleanup: a failure is reported, not thrown)
    async restoreEmailInboxView() {
        if (!this.switchedToMessages) return;
        try {
            if (!await this.emailInboxSwitch.isChecked()) await this.mailTileHeader.locator('.p-inputswitch').click();
            await expect(this.emailInboxSwitch).toBeChecked();
            this.switchedToMessages = false;
        } catch (e) {
            console.warn(`Could not switch the dashboard mail tile back to 'Email Inbox': ${e.message.split('\n')[0]}`);
        }
    }

    // Innermost card of the Messages tile holding the own message (its unique subject) and its Delete Message button
    messageTileRow(subject) {
        return this.page.locator('div').filter({ hasText: subject })
            .filter({ has: this.page.locator('[ptooltip="Delete Message"]') }).last();
    }

    // Deletes only the own message from the Messages tile: waits for its DELETE request and checks it is gone
    async deleteOwnMessageFromTile(subject) {
        const row = this.messageTileRow(subject);
        await expect(row, 'own message is not listed in the Messages tile').toBeVisible();
        await row.locator('[ptooltip="Delete Message"]').click();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/PhoneCallMessage\/\d+$/i.test(new URL(r.url()).pathname)),
            this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed|Yes/ }).click(),
        ]);
        expect(response.ok(), `Delete message API returned ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'Delete message API did not succeed').toBe(true);
        await expect(row).toHaveCount(0);
    }

    // The Messages tile's own Print control (in its header bar, like the Tasks / Events tiles)
    async expectMessagesTilePrint() {
        await expect(this.mailTileHeader.getByRole('combobox', { name: 'Print' }),
            'Messages tile has no Print option (not in the redesigned dashboard tile)').toBeVisible();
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

    // Tasks
    async openTaskForm() {
        await this.AddTaskBtn.click();
    }

    //Verify Print Button
    async verifyPrintButtonVisible() {
        await expect(this.taskPrintBtn).toBeVisible();
        await expect(this.eventPrintBtn).toBeVisible();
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


    async openEventPrintviewPopup() {
        await this.eventPrintBtn.click();
        await this.printPeriodOption.click();
    }

    async openTaskPrintviewPopup() {
        await this.taskPrintBtn.click();
        await this.printPeriodOption.click();
    }


    async verifyDeleteTask() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' })).toBeVisible();
    }


    async verifyDeleteEvent() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Successfully deleted' }).first()).toBeVisible();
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
