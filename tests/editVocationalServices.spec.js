const { test, expect } = require("@playwright/test");
const { Menu } = require("../pages/Menu");
const caseData = require("../data/caseData.json");
const CaseSummarySection = require("../pages/case/CaseSummarySection");
const { ReferforVocationalServicesForm } = require("../pages/components/ReferforVocationalServicesForm");

// Edits the vocational services referral of the automation case: switches the voucher, attaches the test's own file,
// saves, and verifies both after a reload; views and deletes the own file (identified by the id the upload returned).
const FIXTURE = 'tests/fixtures/test-document.pdf';
const FILE_NAME = 'test-document.pdf';

let form;

const openForm = async (page) => {
    await new CaseSummarySection(page).viewReferforVocationalServicesForm();
    await form.waitForOpen();
};

test.describe('Case Summary', () => {
    test.beforeEach(async ({ page }) => {
        form = new ReferforVocationalServicesForm(page);
        await page.goto('/dashboard');
    });

    // the form keeps the id of the document this test uploaded until the test deletes it
    test.afterEach(async () => {
        await form.cleanupOwnDocument();
    });

    test('Referfor Vocational Services Form Edits', async ({ page }) => {
        await new Menu(page).searchForCase(caseData.caseNo);
        await openForm(page);
        await expect(form.fileRows(FILE_NAME), `${FILE_NAME} is already attached (leftover of an earlier run)`).toHaveCount(0);
        await form.enterEditMode();
        const voucher = (await form.selectedVoucher()) === 'SJDB' ? 'RTWSP' : 'SJDB';
        await form.selectVoucher(voucher);
        await form.attachFile(FIXTURE);
        const { document } = await form.saveWithFile(FILE_NAME);

        // Persistence: voucher and file after a reload
        await page.reload();
        await openForm(page);
        expect(await form.selectedVoucher()).toBe(voucher);
        await form.viewOwnFile(FILE_NAME, document.id);

        await form.deleteOwnFile(FILE_NAME, document.id);
        await page.reload();
        await openForm(page);
        await expect(form.fileRows(FILE_NAME)).toHaveCount(0);
    })
})
