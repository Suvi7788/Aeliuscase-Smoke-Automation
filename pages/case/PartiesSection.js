const { expect } = require("@playwright/test");
const { PartyForm } = require("../components/PartyForm");

class PartiesSection {
    // primaryParty: the party every case of the type has (WCAB: 'Applicant'; Personal Injury/Civil/Employment: 'Plaintiff')
    constructor(page, { primaryParty = 'Applicant' } = {}) {
        this.page = page;
        this.primaryParty = primaryParty;
        this.addPartyButton = page.locator('button[ptooltip="Add a new party"]');
        this.editPartyButton = page.getByText('Edit', { exact: true });
        this.partyForm = new PartyForm(page);
        this.deletePartyButton = page.locator('button[ptooltip="Click to delete party from this case"]');
        this.deletePartyConfirmButton = page.getByRole('button', { name: 'Proceed' });
        // latest party list of the open case (see locateOwnParty)
        this.list = null;
        page.on('response', async (response) => {
            if (!PartiesSection.isPartyList(response) || !response.ok()) return;
            try { this.list = (await response.json()).data || []; } catch { /* page closed */ }
        });
        // Applicant card 'Note' button (tooltip 'Click to compose a new note'); the old class chain now hits 'Related Cases'
        this.AddApplicantPartyNoteBtn = page.locator('div')
            .filter({ has: page.getByText('Applicant', { exact: true }) })
            .filter({ has: page.getByRole('button', { name: 'Note', exact: true }) })
            .last()
            .getByRole('button', { name: 'Note', exact: true });
    }

    async openPartyForm() {
        await this.addPartyButton.click();
    }

    // ---- Test-owned parties ------------------------------------------------------------------------------------
    // A case may hold several parties of one type, some added by real users. The cards show no unique value, but the
    // Parties tab renders the parties in the order of GET /api/CaseParties/GetAllPartiesbyCaseId/<caseId> (kept in
    // this.list from every response; Applicant and Employer are not in it). A test-owned party is found in that list by
    // its type and unique comment (-> its id and card position), and its card is then opened and must show that comment
    // before anything is changed or deleted.

    // Panel headers titled with the party type, optionally marked primary/secondary: 'Insurance Carrier (P)' / '(S)'
    partyHeaders(partyType) {
        const escaped = partyType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return this.page.locator('.p-panel-header')
            .filter({ has: this.page.locator('span.cursor-pointer', { hasText: new RegExp(`^\\s*${escaped}(\\s*\\([PS]\\))?\\s*$`) }) });
    }

    // Parties tab content has loaded (every case has its primary party: an Applicant, or a Plaintiff)
    async waitForParties() {
        await expect(this.page.locator('.p-panel-header', { hasText: this.primaryParty }).first()).toBeVisible();
    }

    // The party's view/edit panel (a sidebar inside the Parties tab; the bill sidebar is attached elsewhere)
    get sidePanel() {
        return this.page.getByRole('tabpanel', { name: /Parties/ }).getByRole('complementary');
    }

    get sidePanelComment() {
        return this.sidePanel.locator('textarea[formcontrolname="comments"]');
    }

    static isPartyList(response) {
        return response.request().method() === 'GET'
            && /\/api\/CaseParties\/GetAllPartiesbyCaseId\/\d+$/.test(new URL(response.url()).pathname);
    }

    waitForList() {
        return this.page.waitForResponse(r => PartiesSection.isPartyList(r) && r.ok(), { timeout: 60000 });
    }

    // Opens the Parties tab of the open case
    async openTab(caseTabs) {
        await caseTabs.open('parties');
        await this.waitForParties();
        await this.ensureList();
    }

    // Reloads the case on its Parties tab and waits for the fresh party list
    async reloadTab(caseTabs) {
        const loaded = this.waitForList();
        await this.page.reload();
        await loaded;
        await caseTabs.open('parties');
        await this.waitForParties();
    }

    // The page object may be created after the case loaded its parties: reload once to receive the list
    async ensureList() {
        if (this.list) return;
        const loaded = this.waitForList();
        await this.page.reload();
        await loaded;
        await this.waitForParties();
    }

    ownEntries(partyType, comment) {
        return (this.list || []).filter(p => p.partyTypeName === partyType && p.comments === comment);
    }

    // { party, index }: the one listed party of this type carrying the comment and its card position. The cards of a type
    // follow the list order; when the app shows FEWER cards than listed (Insurance Carrier: one card while a carrier
    // without company is also on the case) index is null and the card is found by its comment (see openOwnParty).
    async locateOwnParty(partyType, comment, { timeout = 30000 } = {}) {
        await this.ensureList();
        let found;
        await expect.poll(async () => {
            const ofType = this.list.filter(p => p.partyTypeName === partyType);
            const own = ofType.filter(p => p.comments === comment);
            if (own.length !== 1) return `${own.length} listed '${partyType}' parties with comment '${comment}'`;
            const shown = await this.partyHeaders(partyType).count();
            if (shown === ofType.length) { found = { party: own[0], index: ofType.indexOf(own[0]) }; return 'found'; }
            if (shown > 0 && shown < ofType.length) { found = { party: own[0], index: null }; return 'found'; }
            return `${shown} '${partyType}' cards shown, ${ofType.length} listed`;
        }, { message: `test-owned '${partyType}' party '${comment}'`, timeout }).toBe('found');
        return found;
    }

    // Opens each card of the type until one shows the comment; returns its index (fallback of openOwnParty)
    async scanCards(partyType, comment) {
        let index;
        await expect(async () => {
            const headers = this.partyHeaders(partyType);
            const count = await headers.count();
            for (let i = 0; i < count; i++) {
                await headers.nth(i).locator('span.cursor-pointer').click();
                await expect(this.sidePanelComment).toBeVisible();
                const own = await expect(this.sidePanelComment).toHaveValue(comment, { timeout: 5000 }).then(() => true, () => false);
                if (own) { index = i; return; }
                await this.closeSidePanel();
            }
            throw new Error(`no '${partyType}' card shows the comment '${comment}' (${count} checked)`);
        }).toPass({ timeout: 60000 });
        return index;
    }

    // Creates a party of the given type with the test's own values ({ company, comment, doctor }, see uniqueParty);
    // asserts the API save and the saved values, and that the new card shows the comment. Returns the saved party.
    async createOwnParty(partyType, own) {
        this.partyType = partyType;
        await this.waitForParties();
        await this.ensureList();
        await this.openPartyForm();
        await this.selectPartyType(partyType);
        // only a Medical Provider has a Doctor field
        await this.partyForm.fillOwnParty(partyType === 'Medical Provider' ? own : { ...own, doctor: undefined });
        const saved = this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/CaseParties$/i.test(new URL(r.url()).pathname));
        await this.partyForm.savePartyForm();
        const response = await saved;
        expect(response.ok(), `party create: HTTP ${response.status()}`).toBeTruthy();
        const body = await response.json();
        expect(body.succeeded, `party create failed: ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect(body.data.partyTypeName).toBe(partyType);
        expect(body.data.company).toBe(own.company);
        expect(body.data.comments).toBe(own.comment);
        await this.verifyPartyCreation();
        const { party } = await this.locateOwnParty(partyType, own.comment);
        expect(party.id, 'the listed party is not the one just saved').toBe(body.data.id);
        await this.openOwnParty(partyType, own.comment);
        await this.closeSidePanel();
        return body.data;
    }

    // Opens the view panel of the test's own party; returns its card index. With retry:false it only checks the
    // current list once and throws "No '<type>' party with the test's comment" when it is not listed.
    async openOwnParty(partyType, comment, { retry = true } = {}) {
        this.partyType = partyType;
        await this.waitForParties();
        await this.ensureList();
        if (!retry && this.ownEntries(partyType, comment).length === 0) {
            throw new Error(`No '${partyType}' party with the test's comment '${comment}' on this case`);
        }
        const { index } = await this.locateOwnParty(partyType, comment);
        await this.dismissOverlays();
        if (index === null) return this.scanCards(partyType, comment);
        await this.partyHeaders(partyType).nth(index).locator('span.cursor-pointer').click();
        await expect(this.sidePanelComment, 'the opened card is not the test-owned party').toHaveValue(comment, { timeout: 15000 });
        return index;
    }

    // Kept for the existing callers; ownership is proven by the list + comment (see locateOwnParty)
    async scanForOwnParty(partyType, comment) {
        return this.openOwnParty(partyType, comment, { retry: false });
    }

    // The side panel's Close button lies over the case header's 'Injury Details' button: once the panel has closed,
    // that button's overlay (and a party card's phone popover) can open and cover the party cards. Close any
    // open overlay with Escape (no side panel is open then) before the next click on a card.
    async dismissOverlays() {
        const overlays = this.page.locator('.p-overlaypanel').filter({ visible: true });
        await expect(async () => {
            if (await overlays.count()) {
                // a hover overlay re-opens while the mouse stays on its button: park the mouse on the Parties title first
                // (on the Case Dashboard there is no Parties title: park on the app logo's corner instead)
                const title = await this.addPartyButton.isVisible() ? await this.addPartyButton.boundingBox() : null;
                if (title) await this.page.mouse.move(title.x + title.width + 60, title.y + title.height / 2);
                else await this.page.mouse.move(100, 5);
                await this.page.keyboard.press('Escape');
            }
            await expect(overlays).toHaveCount(0, { timeout: 1000 });
        }).toPass({ timeout: 15000 });
    }

    // Success toasts (already asserted by then) sit over the panel's Close button and stay while hovered: close them
    async dismissToasts() {
        const closeIcons = this.page.locator('.p-toast-icon-close').filter({ visible: true });
        await expect(async () => {
            if (await closeIcons.count()) await closeIcons.first().click({ timeout: 2000 });
            await expect(closeIcons).toHaveCount(0, { timeout: 1000 });
        }).toPass({ timeout: 15000 });
    }

    // Opens the Applicant's view panel (the automation case's own applicant)
    async openApplicant() {
        await this.waitForParties();
        await this.partyHeaders('Applicant').locator('span.cursor-pointer').click();
        await expect(this.sidePanel).toBeVisible();
    }

    async closeSidePanel() {
        await this.dismissToasts();
        await this.dismissOverlays();                       // e.g. a bill's Options popover left open
        if (await this.sidePanel.isVisible()) await this.sidePanel.locator('button[label="Close"]').click();
        await expect(this.sidePanel).toBeHidden();
        await this.dismissOverlays();
    }

    // Deletes only the test's own party: its card is verified first, the DELETE must target its id, and the refreshed
    // list must no longer contain it. Returns the deleted id.
    async deleteOwnParty(partyType, comment) {
        const index = await this.openOwnParty(partyType, comment);      // the card verified to show the comment
        await this.closeSidePanel();
        const { party } = await this.locateOwnParty(partyType, comment);
        await this.partyHeaders(partyType).nth(index).locator('button[ptooltip="Click to delete party from this case"]').click();
        const deleted = this.page.waitForResponse(r => r.request().method() === 'DELETE'
            && new URL(r.url()).pathname.endsWith(`/api/CaseParties/${party.id}`));
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed/ }).click();
        const response = await deleted;
        expect(response.ok() && (await response.json()).succeeded, `delete of party ${party.id}: HTTP ${response.status()}`).toBeTruthy();
        await this.verifyRecordDeletion();
        // the list is refreshed after the delete: the party is gone and the cards match the list again
        await expect.poll(async () => {
            if ((this.list || []).some(p => p.id === party.id)) return 'still listed';
            return (await this.cardsMatchList(partyType)) ? 'gone' : 'cards not refreshed';
        }, { message: `party ${party.id} is still listed after its delete`, timeout: 30000 }).toBe('gone');
        return party.id;
    }

    // Persistence after a reload: the party is listed with the expected values and its card shows the comment
    async expectOwnPartyPersisted(partyType, comment, caseTabs, expected = {}) {
        await this.reloadTab(caseTabs);
        const { party } = await this.locateOwnParty(partyType, comment);
        for (const [field, value] of Object.entries(expected)) expect(party[field], `persisted ${field}`).toBe(value);
        await this.openOwnParty(partyType, comment);
        await this.closeSidePanel();
        return party;
    }

    // After a reload the deleted party is not listed (by id) and no card of its type carries its comment
    async expectOwnPartyGone(partyType, id, caseTabs) {
        await this.reloadTab(caseTabs);
        expect((this.list || []).map(p => p.id), `party ${id} is still on the case after a reload`).not.toContain(id);
        await expect.poll(() => this.cardsMatchList(partyType), { message: `'${partyType}' cards do not match the party list` }).toBe(true);
    }

    // The cards of a type agree with the list: as many as listed, or fewer for the single-card Insurance Carrier display
    // (an empty placeholder card is shown when none is listed)
    async cardsMatchList(partyType) {
        const listed = (this.list || []).filter(p => p.partyTypeName === partyType).length;
        const shown = await this.partyHeaders(partyType).count();
        return shown === listed || (shown > 0 && shown < listed) || (listed === 0 && shown <= 1);
    }

    // ---- The case's own primary parties: Applicant and Employer (P) ------------------------------------------------
    // One each per case, edited in place (Applicant: PUT /api/CaseApplicant..., Employer: PUT /api/CaseEmployee). The
    // tests change one field of the automation case's own record to a unique value, verify it, and restore the original.
    static primary = {
        Applicant: { header: /^\s*Applicant\s*$/, title: 'Applicant Details', api: /\/api\/CaseApplicant/i,
            field: (panel) => panel.getByRole('textbox', { name: 'Street' }), bodyField: 'street' },
        Employer: { header: /^\s*Employer \(P\)\s*$/, title: 'Employer Details', api: /\/api\/CaseEmployee$/i,
            field: (panel) => panel.locator('textarea[formcontrolname="comments"]'), bodyField: 'comments' },
    };

    // The edit panel of a primary party, wherever it was opened from (Parties tab or case dashboard card)
    primaryPanel(kind) {
        return this.page.getByRole('complementary').filter({ visible: true }).filter({ hasText: PartiesSection.primary[kind].title });
    }

    async openPrimaryParty(kind) {
        await this.waitForParties();
        await this.dismissOverlays();
        await this.page.locator('.p-panel-header span.cursor-pointer', { hasText: PartiesSection.primary[kind].header }).click();
        await expect(this.primaryPanel(kind)).toBeVisible();
        return this.primaryPanel(kind);
    }

    async primaryValue(kind) {
        const panel = this.primaryPanel(kind);
        const field = PartiesSection.primary[kind].field(panel);
        await expect(field).toBeVisible();
        return field.inputValue();
    }

    // In the open panel: Edit -> set the field -> Save; asserts the PUT carried the value and succeeded, and the toast
    async updatePrimaryParty(kind, value) {
        const def = PartiesSection.primary[kind];
        const panel = this.primaryPanel(kind);
        await panel.getByRole('button', { name: 'Edit', exact: true }).click();
        await def.field(panel).fill(value);
        const saved = this.page.waitForResponse(r => r.request().method() === 'PUT' && def.api.test(new URL(r.url()).pathname));
        await panel.getByRole('button', { name: 'Save', exact: true }).click();
        const response = await saved;
        const sent = response.request().postDataJSON();
        const caseId = (this.page.url().match(/case-overview\/(\d+)/) || [])[1];
        expect(String(sent.caseId), `${kind} save is not for the open case`).toBe(caseId);
        expect(sent[def.bodyField], `${kind} save did not send the new ${def.bodyField}`).toBe(value);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `${kind} save failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${kind} successfully update` })).toBeVisible();
        return sent;
    }

    // Persistence: after a reload of the Parties tab the primary party shows the value
    async expectPrimaryValue(kind, value, caseTabs) {
        await this.reloadTab(caseTabs);
        await this.openPrimaryParty(kind);
        await expect(PartiesSection.primary[kind].field(this.primaryPanel(kind))).toHaveValue(value);
        await this.closePrimaryPanel(kind);
    }

    async closePrimaryPanel(kind) {
        await this.dismissToasts();
        const panel = this.primaryPanel(kind);
        if (await panel.isVisible()) await panel.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(panel).toBeHidden();
        await this.dismissOverlays();
    }

    async selectPartyType(partyType) {
        this.partyType = partyType;
        await this.page.getByRole('complementary').getByText(partyType, { exact: true }).click();
    }

    async verifyPartyCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${this.partyType} party was successfully added` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }
    async verifyRecordCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `Record successfully created` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }
    async verifyPartyUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${this.partyType} party was successfully update` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }

    async verifyEmployerApplicantUpdate(party) {
        await expect(this.page.locator('div.p-toast-detail', { hasText: `${party} successfully update` })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }
    async openCreatedParty(partyType) {
        this.partyType = partyType;
        await this.page.getByText(partyType).first().click();
    }
    async navigateToEditParty() {
        await this.editPartyButton.click();
    }


    async verifyRecordDeletion() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Party successfully Deleted' })).toBeVisible();
        await expect(this.addPartyButton).toBeVisible();
    }

    async verifyPriorTreatmentDeletion() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'successfully deleted' })).toBeVisible();
    }

    async openPartyNoteForm() {
        await this.AddApplicantPartyNoteBtn.click();
    }

    //Verify Task Creation
    async verifyNoteCreation() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Record successfully created' })).toBeVisible();
    }

    async verifyMedicalBillAdded() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Medical Bill added successfully' })).toBeVisible();
    }

    async verifyMedicalBillUpdate() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Medical Bill updated successfully' })).toBeVisible();
    }

    async verifyMedicalBillDeletion() {
        await expect(this.page.locator('div.p-toast-detail', { hasText: 'Medical Bill Deleted successfully!' })).toBeVisible();
    }
}

module.exports = { PartiesSection };
