const { expect } = require("@playwright/test");

class CaseTabs {
  constructor(page) {
    this.page = page;
    this.injuryDetails = page.getByText('Injury Details', { exact: true });

    // Tabs
    this.tabs = {
      dashboard: page.getByRole('tab', { name: /^\W*Dashboard$/ }),   // name starts with an icon glyph
      calendar: page.getByRole('tab', { name: 'Calendar' }),
      tasks: page.getByRole('tab', { name: 'Tasks' }),
      notes: page.getByRole('tab', { name: 'Notes' }),
      parties: page.getByRole('tab', { name: 'Parties' }),
      injury: page.getByRole('tab', { name: 'Injury' }),
      documents: page.getByRole('tab', { name: 'Docs' }),
      activity: page.getByRole('tab', { name: 'Activity' }),
      calendar: page.getByRole('tab', { name: 'Calendar' }),
      textMessage: page.getByRole('tab', { name: 'Text Message' }),
      letters: page.getByRole('tab', { name: 'Letters' }),
      medIndex: page.getByRole('tab', {name:'Med Index'}),
      legalForms: page.getByRole('tab', { name: 'Legal Forms' }),
      books: page.getByRole('tab', { name: 'Books' }),
      teamChat: page.getByRole('tab', { name: /Team Chat/ }),
      // case-type tab (same position as WCAB's 'Injury'): Personal Injury / Civil / Employment Law
      accident: page.getByRole('tab', { name: 'Accident' }),
      civil: page.getByRole('tab', { name: 'Civil' }),
      coa: page.getByRole('tab', { name: 'COA' }),
    };

    // Section validators
    this.sections = {
      notes: page.getByRole('textbox', { name: 'Search Notes' }),
      documents: page.getByRole('textbox', { name: 'Search Documents' }),
      calendar: page.getByText('Calendar View', { exact: true }),
      activity: page.getByRole('textbox', { name: 'Search Activity' }),
      letters: page.getByRole('textbox', { name: 'Search Letters' }),
      tasks: page.getByRole('button', { name: 'Deleted Task' }),
      calendar: page.getByText('Calendar View', { exact: true }),
      // 'PD Ratings' button is only present when ratings exist ('Add PD Ratings' otherwise); use the panel heading
      settlement: page.getByText('Settlement Details', { exact: true }),
      parties: page.locator('button[ptooltip="Add a new party"]'),
      books: page.getByText('Financial Losses Summary', { exact: true }),
      teamChat: page.getByPlaceholder('Write a message... Use @ to mention'),
      injury: page.getByText('Injury Details', { exact: true }),
      accident: page.getByRole('tabpanel', { name: /Accident/ }).getByText(/^Accident Intake Information/),
      civil: page.getByRole('tabpanel', { name: /Civil/ }).getByText('Civil Accident Information', { exact: true }),
      coa: page.getByRole('tabpanel', { name: /COA/ }).getByText('Cause of Action', { exact: true }),
    };

    // Route indicators
    this.routes = {
      notes: 'tab=2',
      documents: 'tab=3',
      calendar: 'tab=4',
      activity: 'tab=7',
      letters: 'tab=10',
      textMessage: 'tab=12',
      medIndex: 'tab=11',
      legalForms: 'tab=9'
    };
  }

  async open(tabName) {
    await this.tabs[tabName].click();
  }

  async verifyTabLoaded(tabName) {
    await expect(this.sections[tabName]).toBeVisible();
    // await expect(this.page.url()).toContain(this.routes[tabName]);
  }

  async verifyInjuryTabLoaded() {
    await expect(this.injuryDetails).toBeVisible();
  }
}

module.exports = { CaseTabs };
