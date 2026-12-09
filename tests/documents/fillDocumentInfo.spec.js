const { test } = require("@playwright/test");
const { DocumentList } = require("../../pages/documents/DocumentList");
const documentData = require("../../data/documentData.json");

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

// Acts only on an automation-owned document (never the first document of the shared inbox)
for (const [name, kind] of [['Fill Unassigned Document Info @smoke', 'unassigned'], ['Fill Batchscan Document Info @smoke', 'extract']]) {
    test.describe('Fill Document Info', () => {
        test(name, async ({ page }) => {
            const list = new DocumentList(page, kind);
            const docId = await list.ownDocument();
            await list.selectCase(docId, documentData.caseNo);
            await list.selectInfo(docId, { type: 'WCAB', category: 'Client', subCategory: 'Doctor' });
            await list.saveAndExpectFiled(docId);
        });
    });
}
