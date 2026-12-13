const { expect } = require('@playwright/test');

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Case > Books tab: the case's ledger. The same screen on WCAB, Personal Injury, Civil and Employment Law (verified in
 * UAT, 2026-12-11); only the case context the app sends differs (WCAB: the first injury, PI: the accident info,
 * Employment Law: the COA), which the page objects do not need.
 *
 * Sections (header '<title> (<count>)' followed by its table):
 * - Check Request: 'Request Settle' / 'Request Common' sidebars; rows offer View / Edit only (no delete in the UI).
 * - Client Cost Paid: 'New Outgoing Check' (New Check / Disbursement); rows: View / Edit, Print, Clear, Delete.
 * - Settlement Fees: read-only here (filled from the settlement).
 * - Receipts: 'Add New Received Payment'; rows: View / Edit / Print, Clear, Delete.
 * - Deductions: 'New Deduction' / 'New Cost' (one list, entry type Deduction or Cost); rows: View / Edit, Delete.
 * - Financial Losses Summary: LOSS and DUE per category (Damages, Lost Income, Medical, Misc Costs, Deductions, Other).
 *
 * Own records: Receipts and checks show no memo in their rows, so the test gives them a unique numeric Payment #;
 * Deductions/Costs show their unique description. Every row is also checked against the server list (by the id the
 * save returned) before it is changed or deleted.
 */
class BooksSection {
    static SECTIONS = ['Check Request', 'Client Cost Paid', 'Settlement Fees', 'Receipts', 'Deductions', 'Financial Losses Summary'];
    static ACTIONS = ['Request Settle', 'Request Common', 'New Outgoing Check', 'Add New Received Payment', 'New Deduction', 'New Cost'];
    static LISTS = {
        receipts: /\/api\/CaseBooks\/GetAllReceiptsByCaseId/,
        checks: /\/api\/CaseBooks\/GetAllClientCostPaidByCaseId/,
        deductions: /\/api\/Settlements\/GetAllSettlementsDeductionCostByCaseId/,
        checkRequests: /\/api\/CaseBooks\/GetAllCheckRequestByCaseId/,
    };

    constructor(page) {
        this.page = page;
        this.root = page.locator('app-case-books');
        this.lists = {};
        page.on('response', async (response) => {
            if (response.request().method() !== 'GET' || !response.ok()) return;
            const key = Object.keys(BooksSection.LISTS).find(k => BooksSection.LISTS[k].test(response.url()));
            if (!key) return;
            try { this.lists[key] = (await response.json()).data || []; } catch { /* page closed */ }
        });
    }

    // ---- Navigation ----------------------------------------------------------------------------------------------

    waitForLists() {
        return Promise.all(Object.values(BooksSection.LISTS).map(re =>
            this.page.waitForResponse(r => r.request().method() === 'GET' && re.test(r.url()) && r.ok(), { timeout: 60000 })));
    }

    async open(caseTabs) {
        const loaded = this.waitForLists();
        await caseTabs.open('books');
        await loaded;
        await expect(this.header('Financial Losses Summary')).toBeVisible();
    }

    // Reload: the lists come from the server again
    async reopen(caseTabs) {
        const loaded = this.waitForLists();
        await this.page.reload();
        await caseTabs.open('books');
        await loaded;
        await expect(this.header('Financial Losses Summary')).toBeVisible();
    }

    header(title) {
        return this.root.locator('.books-section-row')
            .filter({ has: this.page.locator('span.header-title', { hasText: new RegExp(`^${escape(title)}( \\(\\d+\\))?$`) }) });
    }

    table(title) {
        return this.header(title).locator('xpath=following-sibling::*[descendant-or-self::table][1]').locator('table').first();
    }

    rows(title) {
        return this.table(title).locator('tbody tr');
    }

    async count(title) {
        const text = await this.header(title).locator('span.header-title').innerText();
        return Number((text.match(/\((\d+)\)/) || [])[1]);
    }

    // the open form (a sidebar; closed ones stay in the page, hidden)
    sidebar(title) {
        return this.page.locator('.p-sidebar').filter({ visible: true }).filter({ hasText: title });
    }

    // The app shows each success toast twice
    async expectToast(text) {
        await expect(this.page.locator('.p-toast-message').filter({ hasText: text }).first()).toBeVisible();
    }

    // Toasts sit over the sidebar's buttons: close them first
    async dismissToasts() {
        const close = this.page.locator('.p-toast-icon-close').filter({ visible: true });
        await expect(async () => {
            if (await close.count()) await close.first().click({ timeout: 2000 });
            await expect(close).toHaveCount(0, { timeout: 1000 });
        }).toPass({ timeout: 15000 });
    }

    async closeForm(form) {
        await this.dismissToasts();
        await form.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(form).toBeHidden();
    }

    // Every section and action is shown, and the section counts match the server lists
    async expectLoaded() {
        for (const title of BooksSection.SECTIONS) await expect(this.header(title), `Books section '${title}'`).toBeVisible();
        for (const name of BooksSection.ACTIONS) await expect(this.root.getByRole('button', { name, exact: true }), `Books action '${name}'`).toBeEnabled();
        expect(await this.count('Check Request')).toBe(this.lists.checkRequests.length);
        expect(await this.count('Client Cost Paid')).toBe(this.lists.checks.length);
        expect(await this.count('Receipts')).toBe(this.lists.receipts.length);
        expect(await this.count('Deductions')).toBe(this.lists.deductions.length);
        // the summary has its LOSS and DUE rows
        await expect(this.table('Financial Losses Summary').getByRole('row').filter({ hasText: /^\s*LOSS/ })).toHaveCount(1);
        await expect(this.table('Financial Losses Summary').getByRole('row').filter({ hasText: /^\s*DUE/ })).toHaveCount(1);
    }

    // LOSS value of a summary column ('Misc Costs', 'Deductions', ...), as a number
    async summaryLoss(column) {
        const table = this.table('Financial Losses Summary');
        const headers = (await table.locator('thead th').allInnerTexts()).map(t => t.trim());
        const index = headers.indexOf(column);
        expect(index, `summary column '${column}'`).toBeGreaterThan(0);
        const cell = table.getByRole('row').filter({ hasText: /^\s*LOSS/ }).locator('td').nth(index);
        return Number((await cell.innerText()).replace(/[^\d.-]/g, ''));
    }

    // ---- Form helpers -------------------------------------------------------------------------------------------

    async pick(form, formControl, option) {
        await form.locator(`p-dropdown[formcontrolname="${formControl}"] .p-dropdown-trigger`).click();
        const item = this.page.locator('li.p-dropdown-item').filter({ hasText: option });
        await expect(item, `dropdown ${formControl} option '${option}'`).toHaveCount(1);
        await item.click();
        // the selection replaced the placeholder (long labels are cut off in the field)
        await expect(form.locator(`p-dropdown[formcontrolname="${formControl}"]`)).not.toContainText(/^\s*Select /);
    }

    async openRowMenu(row, item) {
        await row.locator('button[ptooltip="Options"]').click();
        await this.page.locator('.p-contextmenu').filter({ visible: true }).first().getByRole('menuitem', { name: item }).click();
    }

    // Saves the form; when the app refuses the save with a warning instead of sending it, fails with that warning
    async save(form, method, api) {
        const saved = this.page.waitForResponse(r => r.request().method() === method && api.test(new URL(r.url()).pathname), { timeout: 30000 });
        const warning = this.page.locator('.p-toast-message-warn, .p-toast-message-error').filter({ visible: true }).first();
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        const response = await Promise.race([
            saved,
            warning.waitFor({ timeout: 30000 }).then(async () => ({ refused: (await warning.innerText()).replace(/\s+/g, ' ') })),
        ]);
        saved.catch(() => {});
        expect(response.refused, `the app refused to save (${method} ${api} was not sent): ${response.refused}`).toBeUndefined();
        const body = await response.json();
        expect(response.ok() && body.succeeded, `${method} ${api}: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        await expect(form).toBeHidden();
        return { data: body.data, sent: response.request().postDataJSON() };
    }

    // Confirms the row's delete (dialog names the record), asserts the DELETE of exactly that id and the row is gone
    async confirmDelete(row, button, confirmText, api) {
        await row.locator(`button[ptooltip="${button}"]`).click();
        const dialog = this.page.getByRole('alertdialog').filter({ hasText: confirmText });
        await expect(dialog).toBeVisible();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && api.test(new URL(r.url()).pathname)),
            dialog.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `delete ${api} failed`).toBeTruthy();
        await expect(row).toHaveCount(0);
    }

    // ---- Receipts -------------------------------------------------------------------------------------------------

    // the row showing exactly this value (Payment # / Request ID) as its own text
    // (the receipt number shares its cell with the 'Clear' button)
    rowWithCell(title, value) {
        return this.rows(title).filter({ has: this.page.getByText(String(value), { exact: true }) });
    }

    receiptRow(paymentNo) {
        return this.rowWithCell('Receipts', paymentNo);
    }

    /**
     * Add New Received Payment with the test's unique memo. Payment # is read-only (the app numbers a case's receipts
     * 0001, 0002, ...): the saved number identifies the row. Returns the saved receipt.
     */
    async addReceipt({ category, amount, memo }) {
        await this.root.getByRole('button', { name: 'Add New Received Payment', exact: true }).click();
        const form = this.sidebar('New Received Payment');
        await expect(form).toBeVisible();
        // the app fills in the next number shortly after the form opens
        const paymentField = form.locator('input[formcontrolname="paymentId"]');
        await expect(paymentField).toHaveValue(/^\d+$/);
        const paymentNo = await paymentField.inputValue();
        // no other receipt of the case carries the same number
        expect((this.lists.receipts || []).filter(r => r.paymentId === paymentNo), `receipt number ${paymentNo} already used`).toEqual([]);
        await this.pick(form, 'paymentCategoryId', category);
        await form.locator('input[formcontrolname="amount"]').fill(String(amount));
        await form.locator('textarea[formcontrolname="description"]').fill(memo);
        const { data } = await this.save(form, 'POST', /\/api\/CaseBooks\/AddNewReceivedPayment$/);
        expect(data.description).toBe(memo);
        expect(data.paymentId).toBe(paymentNo);
        await this.expectToast('Receipt added successfully');
        return data;
    }

    // The server list holds the own receipt once, and its row shows the values
    async expectReceipt(own, { category, amount, memo }) {
        const listed = this.lists.receipts.filter(r => r.id === own.id);
        expect(listed.map(r => [r.paymentId, r.description, Number(r.amount)]), `receipt ${own.id} on the server`).toEqual([[own.paymentId, memo, Number(amount)]]);
        const row = this.receiptRow(own.paymentId);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(category);
        await expect(row).toContainText(`$${Number(amount).toFixed(2)}`);
    }

    // View Receipt shows the saved memo (read-only)
    async viewReceipt(own, memo) {
        await this.openRowMenu(this.receiptRow(own.paymentId), 'View Receipt');
        const form = this.page.locator('.p-sidebar').filter({ visible: true }).filter({ has: this.page.locator('textarea[formcontrolname="description"]') });
        await expect(form.locator('textarea[formcontrolname="description"]')).toHaveValue(memo);
        await expect(form.locator('input[formcontrolname="paymentId"]')).toHaveValue(own.paymentId);
        await this.closeForm(form);
    }

    async editReceiptAmount(own, amount) {
        expect(this.lists.receipts.some(r => r.id === own.id), 'the own receipt is not listed').toBe(true);
        await this.openRowMenu(this.receiptRow(own.paymentId), 'Edit Receipt');
        const form = this.page.locator('.p-sidebar').filter({ visible: true }).filter({ has: this.page.locator('input[formcontrolname="amount"]') });
        await expect(form.locator('input[formcontrolname="paymentId"]')).toHaveValue(own.paymentId);
        await form.locator('input[formcontrolname="amount"]').fill(String(amount));
        const { sent } = await this.save(form, 'PUT', /\/api\/CaseBooks\/\w*Receive\w*$/i);
        expect(sent.id ?? sent.Id, 'the update was not sent for the own receipt').toBe(own.id);
    }

    async deleteReceipt(own) {
        expect(this.lists.receipts.some(r => r.id === own.id), 'the own receipt is not listed').toBe(true);
        await this.confirmDelete(this.receiptRow(own.paymentId), 'Delete Receipt', `Delete Payment ID : ${own.paymentId}?`,
            new RegExp(`/api/CaseBooks/DeleteReceivedPayment/${own.id}$`));
    }

    // ---- Client Cost Paid (outgoing checks) ---------------------------------------------------------------------

    checkRow(paymentNo) {
        return this.rowWithCell('Client Cost Paid', paymentNo);
    }

    /** New Outgoing Check (default Payable To: the case's own client) with the unique Payment # and memo. */
    async addOutgoingCheck({ paymentNo, category, amount, memo }) {
        await this.root.getByRole('button', { name: 'New Outgoing Check', exact: true }).click();
        const form = this.sidebar('New Check / Disbursement');
        await expect(form).toBeVisible();
        await form.locator('input[formcontrolname="paymentId"]').fill(paymentNo);
        await this.pick(form, 'paymentCategoryId', category);
        await form.locator('input[formcontrolname="amount"]').fill(String(amount));
        await form.locator('textarea[formcontrolname="description"]').fill(memo);
        const { data } = await this.save(form, 'POST', /\/api\/CaseBooks\/AddNewClientCostPaid$/);
        expect(data.description).toBe(memo);
        expect(data.paymentId).toBe(paymentNo);
        await this.expectToast('Client Cost Paid added successfully');
        return data;
    }

    async expectOutgoingCheck(own, { category, amount, memo }) {
        const listed = this.lists.checks.filter(r => r.id === own.id);
        expect(listed.map(r => [r.paymentId, r.description, Number(r.amount)]), `check ${own.id} on the server`).toEqual([[own.paymentId, memo, Number(amount)]]);
        const row = this.checkRow(own.paymentId);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(category);
        await expect(row).toContainText(`$${Number(amount).toFixed(2)}`);
    }

    async deleteOutgoingCheck(own) {
        expect(this.lists.checks.some(r => r.id === own.id), 'the own check is not listed').toBe(true);
        await this.confirmDelete(this.checkRow(own.paymentId), 'Delete Check', `Delete Client Cost Paid ID : ${own.id}?`,
            new RegExp(`/api/CaseBooks/DeleteClientCostPaid/${own.id}$`));
    }

    // ---- Deductions / Costs ---------------------------------------------------------------------------------------

    deductionRow(description) {
        return this.rows('Deductions').filter({ hasText: description });
    }

    /** New Deduction or New Cost (kind) with the unique description. Returns the saved entry. */
    async addDeductionCost(kind, { amount, description }) {
        await this.root.getByRole('button', { name: `New ${kind}`, exact: true }).click();
        const form = this.sidebar(`New ${kind}`);
        await expect(form).toBeVisible();
        await form.locator('input[formcontrolname="amount"]').fill(String(amount));
        await form.locator('textarea[formcontrolname="description"]').fill(description);
        const { data } = await this.save(form, 'POST', /\/api\/Settlements\/AddNewSettlementsDeductionCost$/);
        expect(data.description).toBe(description);
        expect(data.entryType).toBe(kind);
        await this.expectToast('Deduction Cost added successfully');
        return data;
    }

    async expectDeductionCost(own, kind, { amount, description }) {
        const listed = this.lists.deductions.filter(r => r.id === own.id);
        expect(listed.map(r => [r.entryType, r.description, Number(r.amount)]), `${kind} ${own.id} on the server`).toEqual([[kind, description, Number(amount)]]);
        const row = this.deductionRow(description);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText(kind);
        await expect(row).toContainText(`$${Number(amount).toFixed(2)}`);
    }

    async editDeductionCostDescription(own, kind, description, updated) {
        expect(this.lists.deductions.some(r => r.id === own.id), `the own ${kind} is not listed`).toBe(true);
        await this.openRowMenu(this.deductionRow(description), 'Edit Deduction Cost');
        const form = this.sidebar(`Edit ${kind}`);
        await expect(form.locator('textarea[formcontrolname="description"]')).toHaveValue(description);
        await form.locator('textarea[formcontrolname="description"]').fill(updated);
        const { data } = await this.save(form, 'PUT', /\/api\/Settlements\/UpdateSettlementsDeductionCost$/);
        expect(data.id, `the update was not saved for the own ${kind}`).toBe(own.id);
        expect(data.description).toBe(updated);
    }

    async deleteDeductionCost(own, description) {
        expect(this.lists.deductions.some(r => r.id === own.id), 'the own entry is not listed').toBe(true);
        await this.confirmDelete(this.deductionRow(description), 'Delete Deduction Cost', `Delete Deduction ID : ${own.id}?`,
            new RegExp(`/api/Settlements/DeleteSettlementsDeductionCost/${own.id}$`));
    }

    // ---- Check Requests -------------------------------------------------------------------------------------------

    checkRequestRow(id) {
        return this.rowWithCell('Check Request', id);
    }

    /**
     * Request Common payable to the case's own primary party ('<name> (<Plaintiff|Applicant>)'), with a unique
     * description. Returns the saved request (status Pending). The app appends the payee to the description.
     */
    async addCheckRequest({ payableParty, amount, description }) {
        await this.root.getByRole('button', { name: 'Request Common', exact: true }).click();
        const form = this.sidebar('New Check Request - Common');
        await expect(form).toBeVisible();
        await this.pick(form, 'payableToId', `(${payableParty})`);
        await form.locator('input[formcontrolname="amount"]').fill(String(amount));
        await form.locator('textarea[formcontrolname="description"]').fill(description);
        const { data } = await this.save(form, 'POST', /\/api\/CaseBooks\/AddNewCheckRequest$/);
        expect(data.description.startsWith(description), 'check request saved with the test description').toBe(true);
        expect(Number(data.amount)).toBe(Number(amount));
        expect(data.payableToParty).toBe(payableParty);
        await this.expectToast('Check Request was successfully Added');
        return data;
    }

    async expectCheckRequest(own, { amount, description }) {
        const listed = this.lists.checkRequests.filter(r => r.id === own.id);
        expect(listed.length, `check request ${own.id} on the server`).toBe(1);
        expect(listed[0].description.startsWith(description)).toBe(true);
        const row = this.checkRequestRow(own.id);
        await expect(row).toHaveCount(1);
        await expect(row).toContainText('Pending');
        await expect(row).toContainText(`$${Number(amount).toFixed(2)}`);
        await expect(row).toContainText(`(${own.payableToParty})`);
    }

    // ---- Validation ------------------------------------------------------------------------------------------------

    // Collects the Books create calls a step sent (none may be sent by an invalid form)
    watchCreates() {
        const sent = [];
        const listener = (r) => { if (r.method() === 'POST' && /\/api\/(CaseBooks|Settlements)\/AddNew/.test(r.url())) sent.push(r.url()); };
        this.page.on('request', listener);
        return { sent, stop: () => this.page.off('request', listener) };
    }

    // Receipt: Save with Category and Amount empty keeps the form open, marks both invalid and saves nothing
    async expectReceiptRequiredFields() {
        await this.root.getByRole('button', { name: 'Add New Received Payment', exact: true }).click();
        const form = this.sidebar('New Received Payment');
        await expect(form).toBeVisible();
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(form).toBeVisible();
        await expect(form.locator('p-dropdown[formcontrolname="paymentCategoryId"]')).toHaveClass(/ng-invalid/);
        await expect(form.locator('input[formcontrolname="amount"]')).toHaveClass(/ng-invalid/);
        await this.closeForm(form);
    }

    // Check Request - Common: an amount but neither Payable To nor OR type is refused with a warning
    async expectCheckRequestNeedsPayee(amount) {
        await this.root.getByRole('button', { name: 'Request Common', exact: true }).click();
        const form = this.sidebar('New Check Request - Common');
        await expect(form).toBeVisible();
        await form.locator('input[formcontrolname="amount"]').fill(String(amount));
        await form.getByRole('button', { name: 'Save', exact: true }).click();
        await this.expectToast('Please select either Payable To or Or Type.');
        await expect(form.getByText('Please select either Payable To or OR Type')).toBeVisible();
        await expect(form).toBeVisible();
        await this.closeForm(form);
    }
}

module.exports = { BooksSection };
