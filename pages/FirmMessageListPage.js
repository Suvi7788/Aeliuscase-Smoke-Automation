const { expect } = require('@playwright/test');
const { MessageForm } = require('./components/MessageForm');
const { BasePage } = require('./BasePage');
const endpoints = require('../config/endpoints');
const routes = require('../config/routes');

/**
 * Phone message list (/dashboard/phone-call-messages/0).
 * Each message renders as a header row (Options, subject, Delete) followed by a details row.
 * Messages are always located by their unique subject / details text, never by position.
 */
class FirmMessageListPage extends BasePage {
    constructor(page) {
        super(page);
        this.page = page;
        this.messageForm = new MessageForm(page);
        this.toolbar = page.getByRole('toolbar').filter({ hasText: 'Messages (' });
        this.addMessageBtn = this.toolbar.getByRole('button').first();
        this.printPreview = page.locator('div').filter({ has: page.getByText('Phone Call Messages', { exact: true }) })
            .filter({ has: page.getByRole('button', { name: 'Print' }) })
            .filter({ has: page.getByRole('button', { name: 'All', exact: true }) }).last();
    }

    async open() {
        await this.gotoAndWaitForAPI(routes.MessageList, endpoints.getMessageList);
        await expect(this.toolbar).toBeVisible();
    }

    async verifyMessageListNavigation() {
        await expect(this.page).toHaveURL(/\/dashboard\/phone-call-messages\//);
    }

    headerRow(subject) {
        return this.page.locator('tbody tr').filter({ hasText: subject }).filter({ has: this.page.locator('button[ptooltip="Options"]') });
    }

    detailsRow(subject) {
        return this.headerRow(subject).locator('xpath=following-sibling::tr[1]');
    }

    async openMessageForm() {
        await this.addMessageBtn.click();
        await this.messageForm.expectOpen();
    }

    async createOwnMessage(message, { withTask = false } = {}) {
        await this.openMessageForm();
        await this.messageForm.fillMessage(message);
        if (withTask) await this.messageForm.addTask();
        return this.messageForm.saveNew();
    }

    // Persistence check: reload the list, the message is listed exactly once with its details
    async expectOwnMessage({ subject, details }) {
        await this.open();
        await expect(this.headerRow(subject)).toHaveCount(1);
        await expect(this.detailsRow(subject)).toContainText(details);
    }

    async expectNoMessage(subject) {
        await this.open();
        await expect(this.headerRow(subject)).toHaveCount(0);
    }

    // Options -> menu item of the own message. The list refreshes itself (e.g. marking a message read), which can
    // swallow the click: retry until `opened` is visible.
    async openMenuItem(subject, item, opened) {
        await expect(this.headerRow(subject)).toHaveCount(1);
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) {
                await this.headerRow(subject).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            }
            await menuItem.click({ timeout: 3000 });
            await expect(opened).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    async viewOwnMessage({ subject, details }) {
        const viewer = this.page.locator('div')
            .filter({ has: this.page.locator('span.header-title', { hasText: 'View Message' }) })
            .filter({ hasText: details }).last();
        await this.openMenuItem(subject, 'View Message', viewer);
        // read-only form: the subject is shown in a (disabled) input
        await expect(viewer.locator('input[formcontrolname="subject"]')).toHaveValue(subject);
    }

    async editOwnMessage({ subject, details }, newDetails) {
        await this.openMenuItem(subject, 'Edit Message', this.messageForm.root);
        await this.messageForm.replaceDetails(details, newDetails);
        return this.messageForm.saveUpdate();
    }

    async printOwnMessage({ subject, details }) {
        await this.openMenuItem(subject, 'Print Message', this.printPreview);
        await expect(this.printPreview).toContainText(subject);
        await expect(this.printPreview).toContainText(details);
        await expect(this.printPreview.getByRole('button', { name: 'Print' })).toBeEnabled();
    }

    async deleteOwnMessage(subject) {
        await expect(this.headerRow(subject)).toHaveCount(1);
        await this.headerRow(subject).locator('button[ptooltip="Delete Message"]').click();
        const confirm = this.page.getByRole('alertdialog').filter({ hasText: 'Are you sure you want to delete this message?' });
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/PhoneCallMessage\/\d+$/i.test(new URL(r.url()).pathname)),
            confirm.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok(), `Delete message API returned ${response.status()}`).toBeTruthy();
        expect((await response.json()).succeeded, 'Delete message API did not succeed').toBe(true);
        await expect(this.headerRow(subject)).toHaveCount(0);
    }
}
module.exports = { FirmMessageListPage };
