const { ownRecordTracker } = require('./ownRecords');
const { expect } = require('@playwright/test');
const taskData = require('../../data/taskData.json');
const { TaskForm } = require('../../pages/components/TaskForm');

// Clearly identifiable, unique subject AND description (the app asks 'Duplicate Task' for a repeated description)
const uniqueTask = (label) => {
    const tag = `[${label}] ${new Date().toISOString()}`;
    return { subject: `${taskData.Subject} ${tag}`, description: `${taskData.Description} ${tag}` };
};

/**
 * Test-owned setup: creates a uniquely labelled task, assigned only to the logged-in automation account
 * (taskData.AssigneeValue), through the given entry point, and checks it is listed. View/Update/Delete tests then
 * act only on this task, never on existing/shared ones.
 */
async function createOwnTask(page, openTaskForm, label, list, daysFromNow = 5) {
    const taskForm = new TaskForm(page);
    const task = uniqueTask(label);
    await openTaskForm();
    await taskForm.fillTaskForm(taskData.caseNo, task.subject, taskData.Assignee, task.description, daysFromNow);
    await taskForm.saveNewTask();
    await list.expectListed(task.subject);
    return task;
}

// Removes, after each test, exactly the tasks that test saved (ids from its own create responses)
const taskTracker = () => ownRecordTracker({
    kind: 'Task', createApi: /\/api\/CaseTask\/?$/i, marker: `${taskData.Subject} [`,
    deletePath: (id) => `/api/CaseTask/${id}`,
});

/**
 * Deletes the own task through the list and returns its id (from the DELETE request), so a restore can be checked
 * against exactly this task.
 */
async function deleteOwnTask(page, list, subject) {
    const deleted = page.waitForResponse(r => r.request().method() === 'DELETE' && /\/api\/CaseTask\/\d+$/.test(new URL(r.url()).pathname));
    await list.delete(subject);
    return Number(new URL((await deleted).url()).pathname.split('/').pop());
}

/**
 * Restores ONLY the own deleted task: opens the 'Deleted Task' view, finds the row by its unique subject and checks
 * the restore request targets the expected id (the confirmation does not name the task).
 */
async function restoreOwnDeletedTask(page, list, subject, id) {
    await page.getByRole('button', { name: 'Deleted Task' }).first().click();
    await list.search(subject);
    const row = page.getByRole('row').filter({ has: page.locator('button[ptooltip="Restore Task"]') }).filter({ hasText: subject });
    await expect(row, 'own deleted task is not listed under Deleted Task').toHaveCount(1);
    await row.locator('button[ptooltip="Restore Task"]').click();
    const dialog = page.getByRole('alertdialog').filter({ hasText: 'restore this task' });
    const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === 'PUT' && /\/api\/CaseTask\/UpdateTaskDeleteStatus\/\d+$/.test(new URL(r.url()).pathname)),
        dialog.getByRole('button', { name: /Proceed/ }).click(),
    ]);
    expect(Number(new URL(response.url()).pathname.split('/').pop()), 'restore targeted another task').toBe(id);
    expect((await response.json()).succeeded).toBe(true);
    await expect(page.locator('.p-toast-message').filter({ hasText: 'Successfully Restore the task' })).toBeVisible();
}

module.exports = { deleteOwnTask, restoreOwnDeletedTask, taskTracker, uniqueTask, createOwnTask };
