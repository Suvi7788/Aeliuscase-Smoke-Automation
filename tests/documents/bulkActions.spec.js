const { test } = require('@playwright/test');
const { DocumentActionsPage } = require('../../pages/documents/components/documentActions.component');
const { DocumentList } = require('../../pages/documents/DocumentList');
const { TaskForm } = require('../../pages/components/TaskForm');
const documentData = require('../../data/documentData.json');
const taskData = require('../../data/taskData.json');
const { uniqueTask } = require('../utils/taskSetup');
const { taskTracker } = require("../utils/taskSetup");

// Every task a test saves here is removed afterwards (by the id its own save returned)
const ownTasks = taskTracker();
test.beforeEach(async ({ page }) => { ownTasks.attach(page); });
test.afterEach(async ({ page }) => { await ownTasks.cleanup(page); });

test.beforeEach(async ({ page }) => {
  await page.goto('/dashboard');
});

// Bulk actions on ONE automation-owned document, selected by its own row checkbox
// (previously the first row of the shared inbox, which could be another user's document)
for (const [suite, kind] of [['Bulk Actions Document Unassigned', 'unassigned'], ['Bulk Actions Document Extract', 'extract']]) {
  test.describe(suite, () => {
    test('Bulk action- Delete Document Unassigned', async ({ page }) => {
      const documentActionsPage = new DocumentActionsPage(page);
      const list = new DocumentList(page, kind);
      const docId = await list.ownDocument();
      await list.selectRow(docId);
      await documentActionsPage.verifyBulkActionsVisible();
      await documentActionsPage.selectBulkAction('Delete');
      await documentActionsPage.confirmDeleteDocument();
      await documentActionsPage.verifyToastContains('deleted successfully');
      await list.expectNotListed(docId);
    });

    test('Bulk action- Assign Document Unassigned', async ({ page }) => {
      const documentActionsPage = new DocumentActionsPage(page);
      const list = new DocumentList(page, kind);
      const docId = await list.ownDocument();
      await list.selectRow(docId);
      await documentActionsPage.verifyBulkActionsVisible();
      await documentActionsPage.selectBulkAction('Assign');
      await documentActionsPage.assignDocumentToCase(documentData.caseNo);
      await documentActionsPage.saveDocument();
      // filed to the case: no longer in the inbox
      await list.expectNotListed(docId);
    });

    test('Bulk assign- Create Document Task', async ({ page }) => {
      const documentActionsPage = new DocumentActionsPage(page);
      const list = new DocumentList(page, kind);
      const taskForm = new TaskForm(page);
      const docId = await list.ownDocument();
      await list.selectRow(docId);
      await documentActionsPage.verifyBulkActionsVisible();
      await documentActionsPage.selectBulkAction('Create Task');
      await documentActionsPage.verifyDocumentAttachedToTask();
      const task = uniqueTask(`Bulk Document Task ${docId}`);
      await taskForm.fillTaskForm(taskData.caseNo, task.subject, taskData.Assignee, task.description);
      await taskForm.saveNewTask();
      await documentActionsPage.verifyToastContains('Record successfully created');
    });
  });
}
