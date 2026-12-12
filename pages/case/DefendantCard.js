const { expect } = require('@playwright/test');

/**
 * Case Dashboard 'Defendant (P)' card of a Personal Injury / Civil / Employment Law case (WCAB has none).
 * Every new case shows this card empty (Personal Injury already holds an empty Defendant party record behind it,
 * Civil / Employment Law none). Its title opens the 'Defendant Details' panel; Save fills in the empty record
 * (PUT /api/CaseDefendent) or creates the case's one Defendant (POST /api/CaseDefendent/AddDefendant), and the card
 * ('Name : <first> <last>') and the case title ('<plaintiff> VS <defendant>') show it.
 */
class DefendantCard {
    constructor(page) {
        this.page = page;
        this.title = page.locator('.p-panel-header span.cursor-pointer', { hasText: /^\s*Defendant \(P\)\s*$/ });
        this.card = page.locator('.p-panel').filter({ has: this.title });
        this.panel = page.getByRole('complementary').filter({ hasText: 'Defendant Details' });
        this.firstName = this.panel.locator('[formcontrolname="firstName"] input');
        this.lastName = this.panel.locator('input[formcontrolname="lastName"]');
        this.comments = this.panel.locator('input[formcontrolname="comments"]');
        this.saveBtn = this.panel.getByRole('button', { name: 'Save', exact: true });
        this.successMessage = page.locator('.p-toast-message').filter({ hasText: 'Defendant successfully updated' });
        // header '<plaintiff> vs <defendant>'
        this.caseTitle = page.locator('h4').filter({ hasText: /\svs\s/i }).first();
    }

    // The case shows exactly one Defendant card, without a name yet
    async expectEmpty() {
        await expect(this.card).toHaveCount(1, { timeout: 30000 });
        await expect(this.card).not.toContainText('Name');
    }

    async open() {
        await this.title.click();
        await expect(this.panel).toBeVisible();
    }

    /**
     * Fills the required name fields (first name is an autocomplete: the typed automation name is kept, no suggestion
     * is picked) and a unique comment, saves and returns the saved Defendant.
     */
    async save({ firstName, lastName, comment }) {
        await this.open();
        await this.firstName.fill(firstName);
        await this.lastName.click();                      // closes the first-name suggestions
        await this.lastName.fill(lastName);
        await this.comments.fill(comment);
        await expect(this.firstName).toHaveValue(firstName);
        const [response] = await Promise.all([
            // PUT /api/CaseDefendent when the case already holds the (empty) Defendant record,
            // POST /api/CaseDefendent/AddDefendant when the save creates it
            this.page.waitForResponse(r => (r.request().method() === 'PUT' && /\/api\/CaseDefendent$/i.test(new URL(r.url()).pathname))
                || (r.request().method() === 'POST' && /\/api\/CaseDefendent\/AddDefendant$/i.test(new URL(r.url()).pathname))),
            this.saveBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `Defendant save failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(this.successMessage).toBeVisible();
        await expect(this.panel).toBeHidden();
        return body.data;
    }

    // The card and the case title show the Defendant; the panel shows the saved values
    async expectDefendant({ firstName, lastName, comment }) {
        await expect(this.card).toHaveCount(1, { timeout: 30000 });
        await expect(this.card).toContainText(`${firstName} ${lastName}`);
        await expect(this.caseTitle).toContainText(new RegExp(`\\sVS ${firstName} ${lastName}\\s*$`, 'i'));
        await this.open();
        await expect(this.firstName).toHaveValue(firstName);
        await expect(this.lastName).toHaveValue(lastName);
        await expect(this.comments).toHaveValue(comment);
        await this.panel.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(this.panel).toBeHidden();
    }
}

module.exports = { DefendantCard };
