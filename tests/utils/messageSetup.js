const messageData = require('../../data/messageData.json');
const { FirmMessageListPage } = require('../../pages/FirmMessageListPage');
const { FirmTaskListPage } = require('../../pages/FirmTaskListPage');
const { FirmEventListPage } = require('../../pages/FirmEventListPage');
const { Menu } = require('../../pages/Menu');
const routes = require('../../config/routes');

// Unique subject AND details, so the message (and a task saved from it) can be identified unambiguously
const uniqueMessage = (label) => {
    const tag = `[${label}] ${Date.now()}`;
    return { subject: `${messageData.subjectPrefix} ${tag}`, details: `${messageData.Details} ${tag}` };
};

/**
 * Tracks the messages a test creates and removes leftovers after it (e.g. when an assertion failed before the
 * test's own delete step). Only records with the tracked unique subject are touched: the message, a task
 * created through "Add Task" (it carries the message subject) and the message's calendar event.
 * The app files every phone message as a 'Phone Call' calendar event with the message's subject, and deleting the
 * message does NOT delete that event (app defect): the event is always removed here, also after a passing test.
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
                await deleteOwnMessageEvent(page, subject)
                    .catch(e => console.warn(`Cleanup of the calendar event of test message "${subject}" failed: ${e.message.split('\n')[0]}`));
            }
        },
    };
}

// Deletes the calendar event the app filed for the own message: located by the message's unique subject in the
// Firm Event List (the delete asserts its DELETE /api/CaseEvent/<id> request succeeded)
async function deleteOwnMessageEvent(page, subject) {
    await page.goto('/dashboard');
    await new Menu(page).navigate('calendar', 'firmEventList');
    await new FirmEventListPage(page).eventList.delete(subject);
}

module.exports = { uniqueMessage, messageTracker };
