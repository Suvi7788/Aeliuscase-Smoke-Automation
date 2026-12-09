const { test } = require("@playwright/test");
const { DocumentList } = require("../../pages/documents/DocumentList");
const documentData = require("../../data/documentData.json");

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

// Acts only on an automation-owned document (never the first document of the shared inbox)
for (const [name, kind] of [['Assign Unassigned Document To Case', 'unassigned'], ['Assign Batchscan Document To Case', 'extract']]) {
    test.describe('Assign Document To Case', () => {
        test(name, async ({ page }) => {
            const list = new DocumentList(page, kind);
            const docId = await list.ownDocument();
            await list.selectCase(docId, documentData.caseNo);
            await list.saveAndExpectFiled(docId);
        });
    });
}
