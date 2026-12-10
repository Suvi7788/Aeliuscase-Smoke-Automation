const { expect } = require("@playwright/test");

/**
 * Firm Rolodex (/dashboard/list-rolodex). Entries are firm-wide contacts and the app offers no way to delete
 * one, so tests only edit the dedicated automation records (fixed automation names, see data/rolodexData.json)
 * and add uniquely named, clearly labelled automation entries. Rows are always addressed by their own name.
 */
class RolodexPage {
    constructor(page) {
        this.page = page;
        this.addCompanyBtn = page.getByRole('button', { name: 'New Company' });
        this.addPeopleBtn = page.getByRole('button', { name: 'New Person' });
        this.searchInput = page.getByPlaceholder('Search by name/phone');
        this.title = page.locator('.header-title').filter({ hasText: /^\s*Rolodex\s*\(\d+\)/ });
        this.typePicker = page.getByRole('complementary');
        // the list nests a table inside an outer row: entries are the innermost rows that have an Options button
        this.rows = page.locator('tr:not(:has(tr))').filter({ has: page.locator('button[ptooltip="Options"]') });
    }

    async open() {
        await Promise.all([
            this.page.waitForResponse(r => /\/api\/Rolodex\/AllRolodexes$/.test(r.url()) && r.ok()),
            this.page.goto('/dashboard/list-rolodex'),
        ]);
        await expect(this.addCompanyBtn).toBeVisible();
    }

    sidebar(title) {
        return this.page.locator('.p-sidebar').filter({ visible: true }).filter({ hasText: title });
    }

    // Rows whose text contains every given part (e.g. first and last name)
    row(...parts) {
        let row = this.rows;
        for (const part of parts) row = row.filter({ hasText: part });
        return row;
    }

    // Entry whose row is exactly '<name> <type>' (e.g. the dedicated record, not 'name <timestamp>' entries)
    exactRow(name, type) {
        const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return this.rows.filter({ hasText: new RegExp(`^\\s*${escape(name)}\\s+${escape(type)}\\s*$`) });
    }

    // Filters the list and waits until it has settled. The app pages through POST /api/Rolodex/AllEamsRolodexes
    // ({ searchText, pagination }) until a page comes back empty; the list must then show exactly that many entries,
    // all matching. (The list is briefly 'Rolodex (0)' and empty while the filter applies: that state must not count
    // as "no match", or ensureOwnCompany/ensureOwnPerson would create a duplicate dedicated record.)
    async search(term) {
        let total = 0;
        const lastPage = this.page.waitForResponse(async r => {
            if (!/\/api\/Rolodex\/AllEamsRolodexes$/.test(new URL(r.url()).pathname)) return false;
            let body;
            try { body = r.request().postDataJSON(); } catch { return false; }
            if (!body || body.searchText !== term) return false;
            const data = (await r.json().catch(() => ({}))).data || [];
            total += data.length;
            return data.length === 0;
        }, { timeout: 30000 });
        if (await this.searchInput.inputValue() === term) await this.searchInput.fill('');
        await this.searchInput.fill(term);
        await lastPage;
        await expect.poll(async () => {
            const title = await this.title.textContent().catch(() => '');
            const shown = Number((title.match(/\((\d+)\)/) || [])[1]);
            const rows = await this.rows.count();
            const others = await this.rows.filter({ hasNotText: term }).count();
            return others === 0 && rows === total && shown === total;
        }, { message: `Rolodex list was not filtered by '${term}' (search returned ${total} entries)`, timeout: 20000 }).toBe(true);
    }

    async expectListed(...parts) {
        await this.search(parts[0]);
        await expect(this.row(...parts), `Rolodex entry '${parts.join(' ')}' is not listed`).toHaveCount(1);
    }

    async save(sidebar, method, url, toast) {
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === method && url.test(new URL(r.url()).pathname)),
            sidebar.getByRole('button', { name: 'Save', exact: true }).click(),
        ]);
        const body = await response.json();
        expect(body.succeeded, `Rolodex save failed: ${JSON.stringify(body.errors)}`).toBe(true);
        await expect(this.page.locator('.p-toast-message').filter({ hasText: toast })).toBeVisible();
        await expect(sidebar).toBeHidden();
        return body.data;
    }

    async addCompany(type, name) {
        await this.addCompanyBtn.click();
        await this.typePicker.getByText(type, { exact: true }).click();
        const form = this.page.locator('.p-sidebar').filter({ visible: true }).filter({ has: this.page.locator('input[formcontrolname="company"]') });
        await form.locator('input[formcontrolname="company"]').fill(name);
        return this.save(form, 'POST', /\/api\/CaseParties$/, 'Company added successfully');
    }

    async addPerson(firstName, lastName) {
        await this.addPeopleBtn.click();
        const form = this.page.locator('.p-sidebar').filter({ visible: true }).filter({ has: this.page.locator('input[formcontrolname="spouse"]') });
        await form.locator('input[placeholder="First Name"]').fill(firstName);
        await form.locator('input[placeholder="Last Name"]').fill(lastName);
        return this.save(form, 'POST', /\/api\/CaseApplicant\/AddApplicant$/, 'Person added successfully');
    }

    // The dedicated automation records: found by their fixed automation name, created once when missing
    async ensureOwnCompany(type, name) {
        await this.search(name);
        if (await this.exactRow(name, type).count() === 0) {
            await this.addCompany(type, name);
            await this.open();
            await this.search(name);
        }
        await expect(this.exactRow(name, type), `dedicated Rolodex company '${name}' must be unique`).toHaveCount(1);
        return this.exactRow(name, type);
    }

    async ensureOwnPerson(firstName, lastName) {
        const name = `${firstName} ${lastName}`;
        await this.search(firstName);
        if (await this.exactRow(name, 'Person').count() === 0) {
            await this.addPerson(firstName, lastName);
            await this.open();
            await this.search(firstName);
        }
        await expect(this.exactRow(name, 'Person'), `dedicated Rolodex person '${name}' must be unique`).toHaveCount(1);
        return this.exactRow(name, 'Person');
    }

    // Renames an own automation company (used only to retire duplicates of the dedicated record)
    async renameOwnCompany(row, newName) {
        await this.openMenuItem(row, 'Edit');
        const form = this.sidebar('Edit Company');
        await form.locator('input[formcontrolname="company"]').fill(newName);
        return this.save(form, 'PUT', /\/api\/Rolodex$/, 'Rolodex edited successfully');
    }

    async openMenuItem(row, item) {
        await row.locator('button[ptooltip="Options"]').click();
        await this.page.getByRole('menuitem', { name: item, exact: true }).click();
    }

    async viewCompany(row, name) {
        await this.openMenuItem(row, 'View');
        const view = this.sidebar('View Company');
        await expect(view).toBeVisible();
        await expect(view.locator('input[formcontrolname="company"]')).toHaveValue(name);
        await expect(view.locator('input[formcontrolname="company"]')).not.toBeEditable();
        return view;
    }

    async viewPerson(row, firstName, lastName) {
        await this.openMenuItem(row, 'View');
        const view = this.sidebar('View Person');
        await expect(view).toBeVisible();
        await expect(view.locator('input[placeholder="First Name"]')).toHaveValue(firstName);
        await expect(view.locator('input[formcontrolname="lastName"]')).toHaveValue(lastName);
        return view;
    }

    async editCompanyComment(row, comment) {
        await this.openMenuItem(row, 'Edit');
        const form = this.sidebar('Edit Company');
        await form.locator('textarea[formcontrolname="comments"]').fill(comment);
        return this.save(form, 'PUT', /\/api\/Rolodex$/, 'Rolodex edited successfully');
    }

    async editPersonSpouse(row, spouse) {
        await this.openMenuItem(row, 'Edit');
        const form = this.sidebar('Edit Person');
        await form.locator('input[formcontrolname="spouse"]').fill(spouse);
        return this.save(form, 'PUT', /\/api\/Rolodex\/People$/, 'Person updated successfully');
    }
}

module.exports = { RolodexPage };
