const { test, expect } = require('@playwright/test');
const { Menu } = require('../../pages/Menu');
const { FirmDashboardPage } = require('../../pages/FirmDashboardPage');
const { CaseDashboardSection } = require('../../pages/case/CaseDashboardSection');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { CaseNoteListPage } = require('../../pages/CaseNoteListPage');
const { CaseTaskListPage } = require('../../pages/CaseTaskListPage');
const { CaseEventListPage } = require('../../pages/CaseEventListPage');
const { PartiesSection } = require('../../pages/case/PartiesSection');
const { PartyForm } = require('../../pages/components/PartyForm');
const { NoteForm } = require('../../pages/components/NoteForm');
const { TaskForm } = require('../../pages/components/TaskForm');
const { EventForm } = require('../../pages/components/EventForm');
const { NewCaseWizard } = require('../../pages/components/NewCaseWizard');
const { CaseTypeDetailsTab } = require('../../pages/case/CaseTypeDetailsTab');
const eventData = require('../../data/eventData.json');
const caseTypeData = require('../../data/caseTypeData.json');
const { noteTracker, uniqueNote, createOwnNote } = require('../utils/noteSetup');
const { taskTracker, uniqueTask, createOwnTask } = require('../utils/taskSetup');
const { eventTracker, uniqueEvent, createOwnEvent } = require('../utils/eventSetup');
const { uniqueActivitySummary, openCaseActivity, activityTracker } = require('../utils/activitySetup');
const { uniqueCaseDocFile, openCaseDocs, caseDocTracker } = require('../utils/caseDocSetup');
const { partyTracker, ownPartyLifecycle } = require('../utils/partyLifecycle');
const { uniqueCaseParty, uniqueDetailsText, caseTracker, dedicatedCaseNo } = require('../utils/caseTypeSetup');

/**
 * Smoke tests that are the same for every non-WCAB case type, defined ONCE and registered per case type profile
 * (config/caseTypeProfiles.js) by tests/caseTypes/<type>.spec.js. They reuse the WCAB page objects and test-owned
 * record helpers unchanged; only the case (the type's dedicated automation case) and the case creation wizard differ.
 * Test titles start with '[<tag>]' so one case type can be run with --grep.
 *
 * Data: every record is created by the test itself with a unique automation label and removed again (by the UI where
 * that is what the test checks, otherwise by the trackers through the app's own delete). Cases created by the Create
 * test are soft-deleted after it; the dedicated case is never deleted.
 */
function defineCaseTypeSmoke(profile) {
    // logical case number (resolved per environment by Menu.searchForCase); checked to be provisioned in beforeEach
    const caseNo = profile.caseNo;
    const T = (title) => `[${profile.tag}] ${title}`;

    // Every record kind a test here may create: each test's own records are removed after it
    const ownCases = caseTracker();
    const ownNotes = noteTracker();
    const ownTasks = taskTracker();
    const ownEvents = eventTracker();
    const ownActivities = activityTracker(caseNo);
    const ownDocs = caseDocTracker(caseNo);
    const ownParties = partyTracker();

    const openParties = async (page) => {
        const caseTabs = new CaseTabs(page);
        const partiesSection = new PartiesSection(page, { primaryParty: 'Plaintiff' });
        await new Menu(page).searchForCase(caseNo);
        await partiesSection.openTab(caseTabs);
        return { partiesSection, partyForm: new PartyForm(page), caseTabs };
    };

    test.describe(T(`${profile.label} smoke`), () => {
        test.beforeEach(async ({ page }) => {
            dedicatedCaseNo(profile);
            for (const tracker of [ownCases, ownNotes, ownTasks, ownEvents]) tracker.attach(page);
            await page.goto('/dashboard');
        });

        test.afterEach(async ({ page }) => {
            for (const tracker of [ownNotes, ownTasks, ownEvents, ownCases]) await tracker.cleanup(page);
            await ownActivities.cleanup(page);
            await ownDocs.cleanup(page);
            await ownParties.cleanup(page, openParties);
        });

        // ---- Case creation ------------------------------------------------------------------------------------

        test(T(`Create ${profile.label} Case @smoke`), async ({ page }) => {
            test.setTimeout(180000);
            const party = uniqueCaseParty(profile);
            const detailsText = uniqueDetailsText(profile, 'Create');
            await new FirmDashboardPage(page).openCaseForm();
            const wizard = new NewCaseWizard(page, profile);
            const created = await wizard.createCase({ ...party, detailsText });
            await wizard.verifyCreatedCase(party.firstName, party.lastName);
            // the case-type step was saved with the case
            const details = new CaseTypeDetailsTab(page, profile);
            await details.open(new CaseTabs(page));
            await details.expectDetailsText(detailsText);
            // the new case is found by the global case search
            await page.goto('/dashboard');
            await new Menu(page).searchForCase(created.fileNumber);
            await expect(page).toHaveURL(new RegExp(`/case-overview/${created.id}(\\?|$)`));
        });

        // ---- Case Dashboard -----------------------------------------------------------------------------------

        test(T('Case Dashboard tiles open the Tasks, Calendar and Notes tabs @smoke'), async ({ page }) => {
            const menu = new Menu(page);
            const dashboard = new CaseDashboardSection(page);
            const caseTabs = new CaseTabs(page);
            await test.step('Case Tasks tile', async () => {
                await menu.searchForCase(caseNo);
                await dashboard.navigateToTaskList();
                await caseTabs.verifyTabLoaded('tasks');
            });
            await test.step('Upcoming Events tile', async () => {
                await menu.searchForCase(caseNo);
                await dashboard.navigateToEventList();
                await caseTabs.verifyTabLoaded('calendar');
            });
            await test.step('Notes tile', async () => {
                await menu.searchForCase(caseNo);
                await dashboard.navigateToNoteList();
                await caseTabs.verifyTabLoaded('notes');
            });
        });

        test(T('Case tabs load, including the case type tab @smoke'), async ({ page }) => {
            const caseTabs = new CaseTabs(page);
            await new Menu(page).searchForCase(caseNo);
            await new CaseTypeDetailsTab(page, profile).expectHeaderButton();
            for (const tab of ['parties', 'notes', 'documents', 'calendar', 'tasks', profile.specificTab, 'activity', 'books', 'letters']) {
                await test.step(`${tab} tab`, async () => {
                    await caseTabs.open(tab);
                    await caseTabs.verifyTabLoaded(tab);
                });
            }
            // WCAB's Injury tab is replaced by the case type tab
            await expect(caseTabs.tabs.injury).toHaveCount(0);
        });

        // ---- Notes --------------------------------------------------------------------------------------------

        test(T('Create Note From Case Dashboard @smoke'), async ({ page }) => {
            const dashboard = new CaseDashboardSection(page);
            await new Menu(page).searchForCase(caseNo);
            const noteText = await createOwnNote(page, () => dashboard.openNoteForm(), `${profile.tag} Case Dashboard`, dashboard.noteList);
            await dashboard.verifyRecordCreation();
            await dashboard.noteList.expectListed(noteText);
        });

        test(T('Edit Note From Case Note List @smoke'), async ({ page }) => {
            const noteListPage = new CaseNoteListPage(page);
            const noteForm = new NoteForm(page);
            await new Menu(page).searchForCase(caseNo);
            await new CaseTabs(page).open('notes');
            const noteText = await createOwnNote(page, () => noteListPage.openNoteForm(), `${profile.tag} Edit Note List`, noteListPage.noteList);
            const updatedText = uniqueNote(`${profile.tag} Edited Note List`);
            await noteListPage.navigateToEditNote(noteText);
            await noteForm.editNote(updatedText, noteText);
            await noteForm.saveEditedNote();
            await noteListPage.verifyEditNote();
            await noteListPage.noteList.expectListed(updatedText);
            await noteListPage.noteList.expectNotListed(noteText);
        });

        // ---- Tasks --------------------------------------------------------------------------------------------

        test(T('Create Task From Case Dashboard @smoke'), async ({ page }) => {
            const dashboard = new CaseDashboardSection(page);
            await new Menu(page).searchForCase(caseNo);
            const task = await createOwnTask(page, () => dashboard.openTaskForm(), `${profile.tag} Case Dashboard`, dashboard.taskList);
            await dashboard.verifyRecordCreation();
            await dashboard.taskList.expectListed(task.subject);
        });

        test(T('Update Task From Case Task List @smoke'), async ({ page }) => {
            const taskListPage = new CaseTaskListPage(page);
            const taskForm = new TaskForm(page);
            await new Menu(page).searchForCase(caseNo);
            await new CaseTabs(page).open('tasks');
            const task = await createOwnTask(page, () => taskListPage.openTaskForm(), `${profile.tag} Update Case Task List`, taskListPage.taskList);
            const updated = uniqueTask(`${profile.tag} Updated Case Task List`).description;
            await taskListPage.taskList.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
            await taskForm.verifyTaskView(task.subject, task.description);
            await taskForm.navigateToEdit(task.subject);
            await taskForm.editTaskDetails(updated, task.description);
            await taskForm.saveEditedTask();
            await taskListPage.verifyRecordUpdate();
            // persistence: re-open the task (reloaded from the server)
            await taskListPage.taskList.openMenuItem(task.subject, 'View Task', taskForm.viewToolbar(task.subject));
            await taskForm.verifyTaskView(task.subject, updated);
        });

        test(T('Delete Task From Case Task List @smoke'), async ({ page }) => {
            const taskListPage = new CaseTaskListPage(page);
            await new Menu(page).searchForCase(caseNo);
            await new CaseTabs(page).open('tasks');
            const task = await createOwnTask(page, () => taskListPage.openTaskForm(), `${profile.tag} Delete Case Task List`, taskListPage.taskList);
            await taskListPage.taskList.delete(task.subject, () => taskListPage.verifyDeleteTask());
        });

        // ---- Events -------------------------------------------------------------------------------------------

        test(T('Create Event From Case Dashboard @smoke'), async ({ page }) => {
            const dashboard = new CaseDashboardSection(page);
            await new Menu(page).searchForCase(caseNo);
            const { subject, description } = uniqueEvent(`${profile.tag} Case Dashboard`);
            await dashboard.createCaseDashboardEvent(caseNo, subject, eventData.Assignee, description);
            // the Upcoming Events tile renders the event's details row (description)
            await new EventForm(page).verifyEventListed(description);
        });

        test(T('Edit Event From Case Event List @smoke'), async ({ page }) => {
            const eventListPage = new CaseEventListPage(page);
            const eventForm = new EventForm(page);
            await new Menu(page).searchForCase(caseNo);
            await new CaseTabs(page).open('calendar');
            const event = await createOwnEvent(e => eventListPage.createCaseEventListEvent(caseNo, e.subject, eventData.Assignee, e.description),
                `${profile.tag} Edit Case Event List`, eventListPage.eventList);
            const updated = uniqueEvent(`${profile.tag} Edited Case Event List`).description;
            await eventListPage.eventList.openMenuItem(event.description, 'Edit Event', eventForm.editPanel.root);
            await eventForm.editEventDescription(updated, event.description);
            await eventForm.saveEditedEvent();
            await eventListPage.verifyEventUpdate();
            await eventListPage.eventList.expectListed(updated);
            await eventListPage.eventList.expectNotListed(event.description);
        });

        test(T('Delete Event From Case Event List @smoke'), async ({ page }) => {
            const eventListPage = new CaseEventListPage(page);
            await new Menu(page).searchForCase(caseNo);
            await new CaseTabs(page).open('calendar');
            const event = await createOwnEvent(e => eventListPage.createCaseEventListEvent(caseNo, e.subject, eventData.Assignee, e.description),
                `${profile.tag} Delete Case Event List`, eventListPage.eventList);
            await eventListPage.eventList.delete(event.description, () => eventListPage.verifyDeleteEvent());
        });

        // ---- Activity, Documents, Parties ---------------------------------------------------------------------

        test(T('Add Activity Manually @smoke'), async ({ page }) => {
            const summary = uniqueActivitySummary(`${profile.tag} Add`);
            const { activitySection, caseTabs } = await openCaseActivity(page, caseNo);
            ownActivities.track(summary);
            await activitySection.addOwnActivity(summary);
            await activitySection.expectPersistedCount(summary, caseTabs, 1);
            await activitySection.deleteOwnActivity(summary);
            ownActivities.untrack(summary);
        });

        test.describe(() => {
            // the Docs table is wider than 1280px (same as the WCAB Docs tests)
            test.use({ viewport: { width: 1920, height: 1080 } });

            test(T('Upload And Delete Case Document @smoke'), async ({ page }, testInfo) => {
                const { file, name } = uniqueCaseDocFile(testInfo, `${profile.key}-upload`);
                const { docs, caseTabs } = await openCaseDocs(page, caseNo);
                ownDocs.track(name);
                const docId = await docs.uploadOwnDocument(file, name);
                await docs.reopen(caseTabs);
                await docs.ownDocId(name);
                await docs.deleteOwn(docId, name);
                ownDocs.untrack(name);
            });
        });

        test(T(`${caseTypeData.partyType} Party Lifecycle: create, view, update, delete @smoke`), async ({ page }) => {
            test.setTimeout(240000);
            const parties = await openParties(page);
            await ownPartyLifecycle(page, parties, caseTypeData.partyType, ownParties, { partyOption: caseTypeData.partyOption });
        });
    });
}

module.exports = { defineCaseTypeSmoke };
