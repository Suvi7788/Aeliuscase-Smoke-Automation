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

module.exports = { uniqueTask, createOwnTask };
