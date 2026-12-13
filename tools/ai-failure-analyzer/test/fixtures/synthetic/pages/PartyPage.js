// Synthetic fixture page object, used only by the analyzer's unit tests.
class PartyPage {
  constructor(page) {
    this.page = page;
  }

  async open() {
    await this.page.goto('/parties');
  }

  async fillName(party) {
    await this.page.getByLabel('First name').fill(party.person.firstName);
  }
}

module.exports = { PartyPage };
