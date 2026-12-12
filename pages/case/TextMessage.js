const { expect } = require("@playwright/test");

class TextMessage {
    constructor(page) {
        this.page = page;
        // Text Message tab: the compose button is now 'Create' (was the 'New Message' tooltip button)
        this.textMessageBtn = page.getByRole('tabpanel', { name: /Text Message/ }).getByRole('button', { name: 'Create', exact: true });
        this.fillNameInput = page.locator('p-autocomplete[formcontrolname="toUserId"] input')
        this.selectNameOption = page.getByRole('option', { name: 'test ara office number' });
        this.sendMessageBtn = page.getByRole('button', { name: 'Send' });
        this.verifySuccessMsgConfirm = page.locator('div.p-toast-detail', { hasText: 'Create new conversation successfully' });
        this.contactListBtn = page.getByRole('button', { name: 'Contact List' });
        // Contact List view shows a 'Messages List' toggle back to conversations
        this.contactListVerify = page.getByRole('button', { name: 'Messages List' });
    }
    async addNewTextMessage() {
        await this.textMessageBtn.click();
    }
    async fillName(name){
        await this.fillNameInput.fill(name);
    }
    async selectName(){
        await this.selectNameOption.click();
    }
    async sendMessage(){
        await this.sendMessageBtn.click();
    }
    async verifySuccessMsg(){
        await expect(this.verifySuccessMsgConfirm).toBeVisible();
    }
    async openContactList(){
        await this.contactListBtn.click();
    }
    async verifyContactList(){
        await expect(this.contactListVerify).toBeVisible();
    }


}
module.exports = { TextMessage };