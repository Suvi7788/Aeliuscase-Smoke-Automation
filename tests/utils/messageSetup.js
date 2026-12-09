const messageData = require('../../data/messageData.json');
const { FirmMessageListPage } = require('../../pages/FirmMessageListPage');
const { FirmTaskListPage } = require('../../pages/FirmTaskListPage');
const routes = require('../../config/routes');

// Unique subject AND details, so the message (and a task saved from it) can be identified unambiguously
const uniqueMessage = (label) => {
    const tag = `[${label}] ${Date.now()}`;
    return { subject: `${messageData.subjectPrefix} ${tag}`, details: `${messageData.Details} ${tag}` };
};

/**
 * Tracks the messages a test creates and removes leftovers after it (e.g. when an assertion failed before the
 * test's own delete step). Only records with the tracked unique subject are touched: the message, and a task
 * created through "Add Task" (it carries the message subject).
 */
function messageTracker() {
    const own = [];
    return {
        add(message, { withTask = false } = {}) { own.push({ ...message, withTask }); return message; },
        async cleanup(page) {
            for (const { subject, withTask } of own.splice(0)) {
                try {
                    if (withTask) {
                        const taskPage = new FirmTaskListPage(page);
                        await page.goto(routes.taskList);
                        await taskPage.taskList.search(subject);
                        if (await taskPage.taskList.row(subject).count() === 1) await taskPage.taskList.delete(subject);
                    }
                    const list = new FirmMessageListPage(page);
                    await list.open();
                    if (await list.headerRow(subject).count() === 1) await list.deleteOwnMessage(subject);
                } catch (e) {
                    console.warn(`Cleanup of test message "${subject}" failed: ${e.message.split('\n')[0]}`);
                }
            }
        },
    };
}

module.exports = { uniqueMessage, messageTracker };
