const { expect } = require("@playwright/test");

class UsersPage {
    constructor(page) {
        this.page = page;
        this.createNewUserBtn = page.locator('button[ptooltip="Create New User"]');
        this.optionsBtn = page.locator('button[ptooltip="Options"]').first();
        this.editBtn = page.getByRole('menuitem', { name: 'Edit User' });
        this.saveBtn = page.locator('button:has-text("Save")');
        this.saveSuccessMessage = page.locator('div.p-toast-message-text');
        this.viewBtn = page.getByRole('menuitem', { name: 'View User' });
        // The user row whose Options button openOptions() clicks
        this.firstUserRow = page.getByRole('row').filter({ has: page.locator('button[ptooltip="Options"]') }).first();
        // The View User side panel (its title is a span.header-title; the 'View User' <a> is the menu item, gone once clicked)
        this.viewUserPanel = page.getByRole('complementary')
            .filter({ has: page.locator('.header-title').filter({ hasText: /^\s*View User\s*$/ }) });
    }

    // "First Last" of the row openOptions() acts on (its name cell: "First Last (nick)\nRole : ...\nJob : ...")
    async firstUserName() {
        await expect(this.firstUserRow).toBeVisible();
        const cell = (await this.firstUserRow.locator('td').nth(1).innerText()).split('\n')[0];
        return cell.replace(/\s*\([^)]*\)\s*$/, '').trim();
    }

    async openCreateNewUser() {
        await this.createNewUserBtn.click();
    }
    
    async openOptions() {
        await this.optionsBtn.click();
    }

    async openEditUser() {
        await this.editBtn.click();
    }
    

    async saveProfile(){
        await this.saveBtn.click();
    }

    async saveSuccessMsg(){
        await expect(this.saveSuccessMessage).toBeVisible();
    }

    async openViewUser() {
        await this.viewBtn.click();
    }

    // The View User panel is open and shows the selected user (read-only check)
    async verifyViewUserVisible(expectedName){
        await expect(this.viewUserPanel).toBeVisible();
        const firstName = this.viewUserPanel.locator('input[formcontrolname="firstName"]');
        const lastName = this.viewUserPanel.locator('input[formcontrolname="lastName"]');
        await expect(firstName).not.toHaveValue('');
        if (expectedName) {
            await expect.poll(async () => `${await firstName.inputValue()} ${await lastName.inputValue()}`.trim(),
                'View User panel does not show the selected user').toBe(expectedName);
        }
    }
}
module.exports = { UsersPage };