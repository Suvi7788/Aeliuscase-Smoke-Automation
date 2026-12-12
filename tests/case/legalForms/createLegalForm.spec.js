const { test, expect } = require("@playwright/test");
const { Menu } = require("../../../pages/Menu");
const { CaseTabs } = require("../../../pages/case/CaseTabs");
const { LegalFormsSection } = require("../../../pages/case/legalFormsSection");
const { CaseDocsSection } = require("../../../pages/case/CaseDocsSection");
const caseData = require("../../../data/caseData.json");
const legalFormData = require("../../../data/legalFormData.json");

// The court form viewer and the Docs table need more width than 1280px
test.use({ viewport: { width: 1920, height: 1080 } });

// Case document filed by the test (Doc ID + stored file name), removed in afterEach if the test stopped early
let filed = null;

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    if (!filed) return;
    try {
        await page.goto('/dashboard');
        await new Menu(page).searchForCase(caseData.caseNo);
        await new CaseTabs(page).open('documents');
        const docs = new CaseDocsSection(page);
        await docs.waitForList();
        if (await docs.row(filed.docId).count()) await docs.deleteOwn(filed.docId, legalFormData.form, filed.fileName);
    } catch (e) {
        console.warn(`Court form cleanup failed, check case ${caseData.caseNo} Docs for ${filed.docId}\n${e.message}`);
    }
    filed = null;
});

// The saved form's name ending in -HH-mm, as a RegExp matching it stored in 24-hour or 12-hour time
function storedFormName(savedFile) {
    const m = savedFile.match(/^(.*-)(\d{2})-(\d{2})$/);
    const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!m) return new RegExp(`${esc(savedFile)}\\.pdf`);
    const h12 = String(Number(m[2]) % 12 || 12).padStart(2, '0');
    return new RegExp(`${esc(m[1])}(${m[2]}|${h12})-${m[3]}\\.pdf`);
}

test.describe('Create Note', () => {
    test('Create Note From Case Dashboard', async ({ page }) => {
        const declarant = `${legalFormData.declarantPrefix} ${Date.now()}`;
        await new Menu(page).searchForCase(caseData.caseNo);
        const caseTabs = new CaseTabs(page);
        await caseTabs.open('legalForms');
        const legalForms = new LegalFormsSection(page);
        await legalForms.waitForList();
        await legalForms.openAndMerge(legalFormData.form);
        await legalForms.fillRequiredFields(legalFormData.requiredFields, { declarant, applicantLastName: legalFormData.applicantLastName });
        const savedFile = await legalForms.save();
        const docId = await legalForms.finalizeToCaseDocs();
        // APP DEFECT: Save returns the name with a 24-hour time (..._2026-12-09-20-36) but the document is stored with
        // the 12-hour time and no AM/PM (..._2026-12-09-08-36.pdf): accept exactly these two names of this file
        filed = { docId, fileName: storedFormName(savedFile) };
        // The finalized form is filed as a case document uploaded by the automation user
        await caseTabs.open('documents');
        const docs = new CaseDocsSection(page);
        await docs.waitForList();
        await expect(docs.row(docId)).toHaveCount(1, { timeout: 30000 });
        await expect(docs.row(docId)).toContainText('Uploaded By automation user');
        await docs.deleteOwn(docId, legalFormData.form, filed.fileName);
        filed = null;
    })
})
