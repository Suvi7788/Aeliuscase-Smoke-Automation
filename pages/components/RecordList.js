const { expect } = require('@playwright/test');

/**
 * Row-level actions on ONE task/event, identified by its unique text (never "the first row").
 * Lists render a record as a main row (Options / Delete buttons, subject) plus a details row (description).
 * Depending on the screen the identifying text is in the main row (task subject, event-list subject) or in the
 * details row (dashboard event tile shows only the description), so the actions row is the matched row itself
 * when it holds the Options button, otherwise the row directly above it.
 */
class RecordList {
    /**
     * @param {object} opts
     * @param {import('@playwright/test').Locator} [opts.searchBox] server-side search, for lists that do not render
     *        every record (lazy-loaded / virtual-scroll lists)
     * @param {RegExp} opts.deleteApi path of the DELETE request, e.g. /\/api\/CaseTask\/\d+$/i
     * @param {string} opts.deleteTooltip tooltip of the row's delete button, e.g. 'Delete Task'
     * @param {boolean} [opts.cards] the list renders cards (divs) instead of table rows (firm dashboard tiles)
     * @param {import('@playwright/test').Locator} [opts.scrollArea] container of a virtual-scroll list without search
     *        (case dashboard tiles): it is scrolled step by step so every record gets rendered
     */
    constructor(page, { searchBox = null, deleteApi, deleteTooltip, cards = false, scrollArea = null }) {
        this.page = page;
        this.searchBox = searchBox;
        this.scrollArea = scrollArea;
        this.cards = cards;
        this.deleteApi = deleteApi;
        this.deleteTooltip = deleteTooltip;
    }

    row(text) {
        if (this.cards) {
            // innermost container holding both the record's text and its Options button
            return this.page.locator('div')
                .filter({ has: this.page.getByText(text, { exact: true }) })
                .filter({ has: this.page.locator('button[ptooltip="Options"]') })
                .last();
        }
        return this.page.getByRole('row').filter({ hasText: text });
    }

    actionsRow(text) {
        if (this.cards) return this.row(text);
        return this.row(text).locator(
            'xpath=self::tr[.//button[@ptooltip="Options"]] | preceding-sibling::tr[1][.//button[@ptooltip="Options"]]');
    }

    async search(text) {
        if (!this.searchBox) return;
        await this.searchBox.fill(text);
        await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'GET' && /searchText=./i.test(r.url())),
            this.searchBox.press('Enter'),
        ]);
    }

    // Scroll every scrollable element of the scroll area to the top (step = 0) or one viewport further down.
    // Returns true when all of them are already at the bottom.
    async scrollStep(fromTop) {
        return this.scrollArea.evaluate((area, top) => {
            const scrollers = [area, ...area.querySelectorAll('*')].filter(e =>
                e.scrollHeight > e.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(e).overflowY));
            let atBottom = true;
            for (const e of scrollers) {
                if (top) { e.scrollTop = 0; atBottom = false; continue; }
                if (e.scrollTop + e.clientHeight < e.scrollHeight - 5) atBottom = false;
                e.scrollTop += Math.max(e.clientHeight - 40, 40);
            }
            return atBottom;
        }, fromTop);
    }

    async expectListed(text) {
        await this.search(text);
        if (this.scrollArea) {
            await this.scrollStep(true);
            await expect(async () => {
                if (await this.row(text).count() === 0) await this.scrollStep(false);
                await expect(this.row(text)).toHaveCount(1, { timeout: 1000 });
            }).toPass({ timeout: 30000 });
            await this.row(text).scrollIntoViewIfNeeded();
            return;
        }
        await expect(this.row(text)).toHaveCount(1);
    }

    async expectNotListed(text) {
        await this.search(text);
        if (this.scrollArea) {
            // absent at every scroll position, from top to bottom (after the list has refreshed)
            await expect(this.row(text)).toHaveCount(0);
            await this.scrollStep(true);
            for (let i = 0; i < 100; i++) {
                await expect(this.row(text)).toHaveCount(0);
                if (await this.scrollStep(false)) break;
            }
            await expect(this.row(text)).toHaveCount(0);
            return;
        }
        await expect(this.row(text)).toHaveCount(0);
    }

    // Options -> menu item on the identified record. Lists refresh themselves (e.g. right after a save), which can
    // swallow the click or close the menu: retry until the menu item was clicked and, when given, `opened`
    // (the panel the item opens) is visible.
    async openMenuItem(text, item, opened = null) {
        await this.expectListed(text);
        const menuItem = this.page.getByRole('menuitem', { name: item, exact: true });
        await expect(async () => {
            if (!await menuItem.isVisible()) {
                await this.actionsRow(text).locator('button[ptooltip="Options"]').click({ timeout: 5000 });
            }
            await menuItem.click({ timeout: 3000 });
            if (opened) await expect(opened).toBeVisible({ timeout: 5000 });
        }).toPass({ timeout: 30000 });
    }

    // Deletes only the identified record: waits for its DELETE request, asserts success, then checks it is gone.
    // If a 'Linked time entry' question follows, 'Keep time' is chosen: test records are saved without recorded
    // time, and keeping never removes any time entry.
    // afterDelete (optional): checks run right after the DELETE response, e.g. the success toast (before it fades)
    async delete(text, afterDelete = null) {
        await this.expectListed(text);
        await this.actionsRow(text).locator(`button[ptooltip="${this.deleteTooltip}"]`).click();
        const deleted = this.page.waitForResponse(r =>
            r.request().method() === 'DELETE' && this.deleteApi.test(new URL(r.url()).pathname));
        // Confirmation dialog; button names carry an icon glyph
        await this.page.getByRole('alertdialog').getByRole('button', { name: /Proceed|Yes/ }).click();
        const linkedTime = this.page.getByRole('alertdialog').filter({ hasText: 'Linked time entry' });
        await Promise.race([deleted, linkedTime.waitFor().catch(() => {})]);
        if (await linkedTime.isVisible()) {
            await linkedTime.getByRole('button', { name: /Keep time/ }).click();
        }
        const response = await deleted;
        expect(response.ok(), `Delete API ${response.url()} returned ${response.status()}`).toBeTruthy();
        if (afterDelete) await afterDelete();
        await this.expectNotListed(text);
    }
}

// Factories for the two record types
const taskList = (page, { searchBox = null, cards = false, scrollArea = null } = {}) =>
    new RecordList(page, { searchBox, cards, scrollArea, deleteApi: /\/api\/CaseTask\/\d+$/i, deleteTooltip: 'Delete Task' });
const eventList = (page, { searchBox = null, cards = false, scrollArea = null } = {}) =>
    new RecordList(page, { searchBox, cards, scrollArea, deleteApi: /\/api\/CaseEvent\/\d+$/i, deleteTooltip: 'Delete Event' });

module.exports = { RecordList, taskList, eventList };
