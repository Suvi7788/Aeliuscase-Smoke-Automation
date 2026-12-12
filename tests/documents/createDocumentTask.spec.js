const { test } = require("@playwright/test");
const { DocumentList } = require("../../pages/documents/DocumentList");
const { CreateDocumentTaskComponent } = require("../../pages/documents/components/createDocumentTask.component");
const { TaskForm } = require("../../pages/components/TaskForm");
const documentData = require("../../data/documentData.json");
const taskData = require("../../data/taskData.json");
const { uniqueTask } = require("../utils/taskSetup");
const { taskTracker } = require("../utils/taskSetup");

// Every task a test saves here is removed afterwards (by the id its own save returned)
const ownTasks = taskTracker();
test.beforeEach(async ({ page }) => { ownTasks.attach(page); });
test.afterEach(async ({ page }) => { await ownTasks.cleanup(page); });

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

// Creates a uniquely labelled task (assigned to the automation account) from an automation-owned document
for (const [name, kind] of [['Create Document Task - List Unassigned', 'unassigned'], ['Create Document Task - List Extract', 'extract']]) {
    test.describe('Create Document Task', () => {
        test(name, async ({ page }) => {
            const list = new DocumentList(page, kind);
            const createDocumentTaskComponent = new CreateDocumentTaskComponent(page);
            const taskForm = new TaskForm(page);
            const docId = await list.ownDocument();
            await list.selectCase(docId, documentData.caseNo);
            await list.rowMenu(docId, 'Create Task');
            await createDocumentTaskComponent.verifyDocumentAttachedToTask();
            const task = uniqueTask(`Document Task ${docId}`);
            await taskForm.fillTaskForm(taskData.caseNo, task.subject, taskData.Assignee, task.description);
            await taskForm.saveNewTask();
            await createDocumentTaskComponent.verifyTaskCreation();
        });
    });
}
