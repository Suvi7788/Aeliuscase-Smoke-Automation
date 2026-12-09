const { expect } = require('@playwright/test');

/**
 * Row-level actions on ONE note, identified by its unique text (never "the first row").
 * Note tables render each note as a header row (Options / Delete Note buttons) followed by a row with the
 * note text, so actions are taken on the row immediately preceding the note's text row.
 */
class NoteList {
    // searchBox (optional): lists that render only part of their notes (the case-dashboard Notes tile uses a
    // virtual-scroll table) are first filtered server-side to the note's unique text
    constructor(page, searchBox = null) {
        this.page = page;
        this.searchBox = searchBox;
    }

    async search(noteText) {
        if (!this.searchBox) return;
        await this.searchBox.fill(noteText);
        await Promise.all([
            this.page.waitForResponse(r => /\/api\/CaseNote\/Search/i.test(r.url()) && r.url().includes('searchText=' + encodeURIComponent(noteText).slice(0, 20))),
            this.searchBox.press('Enter'),
        ]);
    }

    textRow(noteText) {
        return this.page.getByRole('row').filter({ hasText: noteText });
    }

    actionsRow(noteText) {
        return this.textRow(noteText).locator('xpath=preceding-sibling::tr[1]');
    }

    async expectListed(noteText) {
        await this.search(noteText);
        await expect(this.textRow(noteText)).toHaveCount(1);
    }

    async expectNotListed(noteText) {
        await this.search(noteText);
        await expect(this.textRow(noteText)).toHaveCount(0);
    }

    // Options -> menu item; retried because a list refresh can swallow the click or close the menu
    async openMenuItem(noteText, item) {
        await this.expectListed(noteText);
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) {
                await this.actionsRow(noteText).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            }
            await menuItem.click({ timeout: 3000 });
        }).toPass({ timeout: 30000 });
    }

    async view(noteText) {
        await this.openMenuItem(noteText, 'View Note');
    }

    async edit(noteText) {
        await this.openMenuItem(noteText, 'Edit Note');
    }

    // Deletes only the identified note: waits for DELETE {baseApiUrl}/CaseNote/{id}, then checks it is gone.
    // Confirmation 'Are you sure ... note ID <n>?' -> Proceed (button name carries an icon glyph). The case-note
    // list (Notes tab / dashboard tile) then asks 'Linked time entry': test notes are saved without recorded time,
    // so 'Keep time' (deleteLinkedTime=false) is chosen - it never removes any time entry.
    async delete(noteText) {
        await this.expectListed(noteText);
        await this.actionsRow(noteText).locator('button[ptooltip="Delete Note"]').click();
        const deleted = this.page.waitForResponse(r =>
            r.request().method() === 'DELETE' && /\/api\/CaseNote\/\d+$/i.test(new URL(r.url()).pathname));
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed/ }).click();
        const linkedTime = this.page.getByRole('alertdialog').filter({ hasText: 'Linked time entry' });
        await Promise.race([deleted, linkedTime.waitFor().catch(() => {})]);
        if (await linkedTime.isVisible()) {
            await linkedTime.getByRole('button', { name: /Keep time/ }).click();
        }
        const response = await deleted;
        expect(response.ok(), `Delete note API ${response.url()} returned ${response.status()}`).toBeTruthy();
        await this.expectNotListed(noteText);
    }
}

module.exports = { NoteList };
