const { expect } = require('@playwright/test');

class SettingsPanal {
    constructor(page) {
        this.page = page;
        this.adminToolsPanel = page.getByRole('button', { name: 'Admin / Tools' });

        this.users = page.getByText('Users', { exact: true });
        this.userPolicy = page.getByText('User Policy', { exact: true });
        this.employeeCases = page.getByRole('treeitem', { name: 'Employee Cases' });
        this.employeeTasks = page.getByRole('treeitem', { name: 'Employee Tasks' })
        this.firmSettings = page.getByRole('link', { name: 'Firm Settings' });
        this.announcements = page.getByText('Announcements', { exact: true });

        this.settingsBtn = page.locator('#layout-config-button');
        this.adminToolsDropdownBtn =page.getByRole('button', {name: 'Admin / Tools'}); //case dropdown is the same as admin tools dropdown locator
        this.employeeTasksCount = page.getByText('Employee Open Task Summary')
        this.printButton = page.getByRole('button', { name: 'Print' });
    }

    async openSettingsPanal(){
        await this.settingsBtn.click();
    }

    // The Admin / Tools section may already be expanded when the settings panel opens: clicking it then would
    // collapse it, so it is only expanded (never toggled)
    async openAdminToolsDropdown(){
        await this.openAdminToolsPanel();
    }

    async openAdminToolsPanel() {
        await expect(this.adminToolsPanel).toBeVisible();
        if (await this.adminToolsPanel.getAttribute('aria-expanded') !== 'true') {
            await this.adminToolsPanel.click();
        }
        await expect(this.adminToolsPanel).toHaveAttribute('aria-expanded', 'true');
    }

  async goToFirmSettings() {
    await this.openAdminToolsPanel();
    await this.firmSettings.click();
  }
  async openAdminTool(menuName) {
    await this.openAdminToolsPanel();
    await this.page.getByText(menuName, { exact: true }).click();
  }
  async openEmployeeCases() {
    await this.employeeCases.click();
  }
  async openEmployeeTasks() {
    await this.employeeTasks.click();
  }
  // Employee Open Task Summary page loaded with its table (the title is covered by the wrapped top menu at
  // 1280px, so it is asserted rather than clicked)
  async openEmployeeTasksVerify() {
    await expect(this.employeeTasksCount).toBeVisible();
    await expect(this.page.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  }
  async printEmployeeTasksCount() {
    await expect(this.printButton).toBeVisible();
  }
  // Print opens the printout in a new window
  async printEmployeeTasksCountVerify() {
    const [popup] = await Promise.all([
      this.page.waitForEvent('popup'),
      this.printButton.click(),
    ]);
    expect(popup, 'print window opened').toBeTruthy();
  }
  // The settings panel does not block the page; the old click on the page title was intercepted by the top menu
  async closeAdminToolsDropdown(){
    await this.openEmployeeTasksVerify();
  }

}
module.exports = { SettingsPanal };