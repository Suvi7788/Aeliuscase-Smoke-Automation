const { test, expect } = require('@playwright/test');
const { caseTypeProfiles } = require('../../config/caseTypeProfiles');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { TeamChatGroups } = require('../../pages/case/TeamChatGroups');
const data = require('../../data/teamChatData.json');
const { ownRecordTracker } = require('../utils/ownRecords');
const { uniqueText, openDedicatedCase } = require('../utils/caseTypeSetup');

/**
 * Team Chat groups, direct messages, participants and case discussions with ONE approved test participant
 * (data.testParticipant, a UAT firm user approved by the project owner). Titles: '[Firm] Team Chat - <scenario>' for the
 * firm-wide groups and direct message, '[<tag>] Team Chat - <scenario>' for the case discussion of each case type.
 *
 * NOTIFICATION SAFETY
 * - Only the approved test participant is ever picked, added or mentioned; every post or change first checks that the
 *   conversation's participants are the automation user and that person only.
 * - Each test creates its own group (a unique 'Test Automation Team Chat' name); the direct message is the one
 *   conversation between the automation user and the test participant, used only if the automation user started it.
 *   No existing conversation of other users is opened for writing.
 * - Every message checks who the server delivers it to (recipientUserIds) and, for a mention, who it notifies
 *   (notifiedUserIds): only the automation user and the test participant. The frontend shows chat notices in the app
 *   only (no browser push, no email call); whether the server sends anything else (e.g. email) was not verifiable here.
 * - Case discussions run only where profile.teamChatDiscussion allows; the discussion's participants are checked to be
 *   exactly the automation user and the test participant (no case member is added by the app).
 *
 * TEST DATA AND CLEANUP (after every test, also when it fails; only conversations this test created, ownership checked
 * again): test messages are soft-deleted ('This message was deleted'); groups: the test participant is removed and the
 * group archived for the automation user; case discussions: the automation user hands Admin to the test participant
 * (the last admin cannot leave), leaves and hides it. The app has no way to delete a conversation for everybody, so the
 * groups and discussions stay in the test participant's inbox (marked 'Test Automation Team Chat').
 */
const person = data.testParticipant;
const automation = data.automationUser;
const firm = { tag: 'Firm' };

const messages = ownRecordTracker({ kind: 'Team Chat message', createApi: /\/api\/Chat\/Conversations\/\d+\/messages$/, marker: data.messagePrefix,
    deletePath: (id) => `/api/Chat/Messages/${id}`, deleteParams: {} });
let created = [];              // { id, kind: group | discussion | direct } created or opened by the test
let chat = null;

const newChat = (page) => (chat = new TeamChatGroups(page, { automationUser: automation, approved: [person] }));
const groupName = (profile, label) => uniqueText(data.messagePrefix, profile, label).slice(0, 80);  // names take 80 characters
const both = () => [automation, person.name];

/** The message reached only the automation user and the test participant. */
const expectRecipients = (message) => {
    expect([...message.recipientUserIds].sort(), 'message delivered to someone else').toEqual([chat.automationUserId(), person.id].sort());
};

test.describe('Team Chat groups and direct messages', () => {
    test.use({ viewport: { width: 1920, height: 1080 } });

    test.beforeEach(async ({ page }) => {
        created = [];
        chat = null;
        messages.attach(page);
    });

    test.afterEach(async ({ page }, testInfo) => {
        testInfo.setTimeout(testInfo.timeout + 120000);   // the cleanup runs also after a test timed out
        await messages.cleanup(page);              // first: deleting needs the automation user still in the conversation
        if (chat) for (const c of created) await chat.cleanupConversation(c);
    });

    // A new group with the test participant, opened on the Team Chat page
    const createTestGroup = async (page, label) => {
        newChat(page);
        await chat.openChatPage();
        const title = groupName(firm, label);
        const group = await chat.createGroup({ title, person });
        created.push({ id: group.id, kind: 'group' });
        chat.allowParticipants(both());
        return { group, title };
    };

    test.describe('Groups', () => {
        test('[Firm] Team Chat - Create Group With Test Participant @smoke', async ({ page }) => {
            const { group, title } = await createTestGroup(page, 'Group');
            expect(group.conversationType).toBe(2);
            expect(group.caseId).toBeNull();
            expect(group.title).toBe(title);
            expect(group.createdByUserId).toBe(chat.automationUserId());
            chat.expectServerParticipants([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);
            await chat.expectThreadHeader(title, 'Group');
            await expect(chat.details).toContainText('Group chat');
            await chat.expectParticipantList([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);
            await expect(chat.details.locator('section').filter({ hasText: 'About' })).toContainText(automation);
            await expect(chat.systemMessage(`${person.name} was added to the group.`)).toHaveCount(1);
            // listed under Groups, and the same after a reload
            await chat.filterList('Groups');
            await expect(chat.listItem(title)).toHaveCount(1);
            await chat.reloadChat();
            await chat.expectThreadHeader(title, 'Group');
            await chat.expectParticipantList([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);
            await expect(chat.groupNameField()).toHaveValue(title);
        });

        test('[Firm] Team Chat - Rename Group and Settings Persist @smoke', async ({ page }) => {
            const { title } = await createTestGroup(page, 'Group');
            const renamed = groupName(firm, 'Group Renamed');
            await expect(chat.groupNameField()).toHaveValue(title);
            await chat.renameConversation(renamed);
            await chat.expectThreadHeader(renamed, 'Group');
            const { default: initial, test: changedTo } = data.postPermission;
            await chat.expectPostPermission(initial.label);
            await chat.setPostPermission(changedTo.label, changedTo.value);
            await chat.reloadChat();
            expect(chat.conversation.title).toBe(renamed);
            expect(chat.conversation.postPermission).toBe(changedTo.value);
            await chat.expectThreadHeader(renamed, 'Group');
            await expect(chat.groupNameField()).toHaveValue(renamed);
            await chat.expectPostPermission(changedTo.label);
            await expect(chat.listItem(renamed)).toHaveCount(1);
            await expect(chat.listItem(title)).toHaveCount(0);
            // the automation user (Admin) may still post under 'Admins only'
            await expect(chat.compose).toBeEditable();
        });

        test('[Firm] Team Chat - Change Participant Role @smoke', async ({ page }) => {
            await createTestGroup(page, 'Group Roles');
            for (const role of ['Moderator', 'Admin', 'Member']) {
                await chat.changeRole(person, role);
                await chat.reloadChat();
                chat.expectServerParticipants([{ name: person.name, role }, { name: automation, role: 'Admin' }]);
                await chat.expectParticipantList([{ name: person.name, role }, { name: automation, role: 'Admin' }]);
            }
        });

        test('[Firm] Team Chat - Remove and Add Participant @smoke', async ({ page }) => {
            await createTestGroup(page, 'Group Members');
            const added = `${person.name} was added to the group.`;
            const removed = `${person.name} was removed from the group by ${automation}.`;
            await chat.removeParticipant(person);
            chat.expectServerParticipants([{ name: automation, role: 'Admin' }]);
            await chat.expectParticipantList([{ name: automation, role: 'Admin' }]);
            await expect(chat.systemMessage(removed)).toHaveCount(1);
            await chat.reloadChat();
            await chat.expectParticipantList([{ name: automation, role: 'Admin' }]);
            await expect(chat.systemMessage(removed)).toHaveCount(1);

            await chat.addParticipant(person);
            chat.expectServerParticipants([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);
            await chat.expectParticipantList([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);
            // the server keeps one system message per change: added, removed, added
            const system = (await chat.serverMessages()).filter(m => m.messageType === 2).map(m => m.body);
            expect(system).toEqual([added, removed, added]);
            // the thread shows them as saved, live (before any reload). Soft: on a mismatch (UAT 2026-12-11: the
            // re-add notice is shown twice until a reload) the test fails, after the checks below have run
            await expect.soft(chat.systemMessage(added), 'the thread shows a different number of "added" notices than were saved').toHaveCount(2);
            await chat.reloadChat();
            await chat.expectParticipantList([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);
            await expect(chat.systemMessage(added)).toHaveCount(2);
            await expect(chat.systemMessage(removed)).toHaveCount(1);
        });

        test('[Firm] Team Chat - Group Messages With Test Participant @smoke', async ({ page }) => {
            await createTestGroup(page, 'Group Messages');
            const own = { sender: automation, channelKey: null };
            const firstText = groupName(firm, 'Group Message');
            const first = await chat.sendMessage(firstText);
            expectRecipients(first);
            expect(first.notifiedUserIds).toEqual([]);
            await chat.expectOwnMessage(first, { text: firstText, ...own });

            const mentionText = uniqueText(data.messagePrefix, firm, 'Mention');
            const mention = await chat.sendMention(mentionText, person);
            expectRecipients(mention);
            expect(mention.notifiedUserIds, 'only the mentioned person is notified').toEqual([person.id]);

            const replyText = uniqueText(data.messagePrefix, firm, 'Reply');
            const reply = await chat.replyTo(first, firstText, replyText);
            expectRecipients(reply);

            const editedText = uniqueText(data.messagePrefix, firm, 'Group Message Edited');
            await chat.editMessage(first, editedText);

            const goneText = uniqueText(data.messagePrefix, firm, 'Message To Delete');
            const gone = await chat.sendMessage(goneText);
            await chat.deleteMessage(gone, goneText);
            messages.untrack(gone.id);

            await chat.reloadChat();
            await expect(chat.messageRow(first.id).locator('.msg-body')).toHaveText(editedText);
            await chat.expectEditHistory(first, firstText, editedText);
            await expect(chat.messageRow(mention.id).locator('.chat-mention')).toHaveText(`@${person.name}`);
            await expect(chat.messageRow(reply.id).locator('.msg-body')).toHaveText(replyText);
            await chat.expectDeleted(gone, goneText);
            await chat.expectOrder([first, mention, reply, gone]);
            // saved as shown: the edit, the reply to the first message, the mention of the participant, the deletion
            const saved = await chat.serverMessages();
            const byId = (m) => saved.find(s => s.id === m.id);
            expect(byId(first)).toMatchObject({ body: editedText, isEdited: true, isDeleted: false });
            expect(byId(reply)).toMatchObject({ body: replyText, parentMessageId: first.id });
            expect(byId(mention).mentions.map(m => m.userId)).toEqual([person.id]);
            expect(byId(gone).isDeleted).toBe(true);
        });
    });

    test.describe('Direct message', () => {
        test('[Firm] Team Chat - Direct Message With Test Participant @smoke', async ({ page }) => {
            newChat(page);
            await chat.openChatPage();
            const direct = await chat.openDirect(person);
            created.push({ id: direct.id, kind: 'direct' });
            // the one direct conversation of the two: started by the automation user (never someone else's), the
            // automation user and the test participant only
            expect(direct.conversationType).toBe(1);
            chat.allowParticipants(both());
            expect(direct.createdByUserId, 'UNSAFE: the direct conversation was not started by the automation user').toBe(chat.automationUserId());
            chat.expectServerParticipants([{ name: person.name, role: 'Member' }, { name: automation, role: 'Member' }]);
            expect(direct.otherUserId).toBe(person.id);
            await chat.expectThreadHeader(person.name, 'Direct message');
            await chat.expectParticipantList([{ name: person.name, role: 'Member' }, { name: automation, role: 'Member' }]);
            // a direct message has no group settings, and nobody can be added or removed
            await expect(chat.groupNameField()).toHaveCount(0);
            await expect(chat.addButton()).toHaveCount(0);
            await expect(chat.details.locator('button[title="Remove from group"]')).toHaveCount(0);

            const own = { sender: automation, channelKey: null };
            const firstText = uniqueText(data.messagePrefix, firm, 'Direct Message');
            const first = await chat.sendMessage(firstText);
            expectRecipients(first);
            await chat.expectOwnMessage(first, { text: firstText, ...own });
            const replyText = uniqueText(data.messagePrefix, firm, 'Direct Reply');
            const reply = await chat.replyTo(first, firstText, replyText);
            expectRecipients(reply);
            const editedText = uniqueText(data.messagePrefix, firm, 'Direct Message Edited');
            await chat.editMessage(first, editedText);
            const goneText = uniqueText(data.messagePrefix, firm, 'Direct Message To Delete');
            const gone = await chat.sendMessage(goneText);
            await chat.deleteMessage(gone, goneText);
            messages.untrack(gone.id);

            // opening it again from 'New message' gives the same conversation
            const again = await chat.openDirect(person);
            expect(again.id).toBe(direct.id);
            await chat.reloadChat();
            await chat.expectThreadHeader(person.name, 'Direct message');
            await expect(chat.messageRow(first.id).locator('.msg-body')).toHaveText(editedText);
            await chat.expectEditHistory(first, firstText, editedText);
            await chat.expectReply(reply, { ...first, senderName: automation }, editedText, replyText);
            await chat.expectDeleted(gone, goneText);
            await chat.expectOrder([first, reply, gone]);
        });
    });

    // ---- case discussions: per case type -----------------------------------------------------------------------

    for (const profile of Object.values(caseTypeProfiles)) {
        test.describe(`[${profile.tag}] ${profile.label} case discussion`, () => {
            test.skip(!profile.teamChatDiscussion, `Blocked for notification safety: the ${profile.label} automation case's team includes real firm users; not verified that a discussion on it stays with the people picked (profile.teamChatDiscussion=false)`);

            test(`[${profile.tag}] Team Chat - Case Discussion With Test Participant @smoke`, async ({ page }) => {
                newChat(page);
                const caseTabs = new CaseTabs(page);
                const caseId = await openDedicatedCase(page, profile);
                await chat.open(caseTabs);
                const caseConversation = chat.conversation;
                expect(caseConversation.caseId).toBe(caseId);

                const title = groupName(profile, 'Discussion');
                const discussion = await chat.createGroup({ title, person, caseId, caseName: caseConversation.caseName });
                created.push({ id: discussion.id, kind: 'discussion' });
                chat.allowParticipants(both());
                expect(discussion.conversationType).toBe(2);
                expect(discussion.caseId).toBe(caseId);
                expect(discussion.id).not.toBe(caseConversation.id);
                expect(discussion.title).toBe(title);
                expect(discussion.channels.map(c => c.displayName)).toEqual(TeamChatGroups.CHANNELS);
                chat.expectServerParticipants([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);

                await expect(chat.thread.locator('.thread-kind')).toHaveAttribute('data-kind', 'Case discussion');
                const about = chat.details.locator('section').filter({ hasText: 'About' });
                await expect(about).toContainText(caseConversation.caseNumber);
                await expect(about).toContainText(profile.label);
                await chat.expectParticipantList([{ name: person.name, role: 'Member' }, { name: automation, role: 'Admin' }]);

                // messages: in a channel of the discussion, delivered to the two of them only
                await chat.selectChannel(data.channel);
                const text = uniqueText(data.messagePrefix, profile, 'Discussion Message');
                const message = await chat.sendMessage(text);
                expectRecipients(message);
                expect(message.caseChannelId).toBe(chat.channel(data.channel).id);
                const mention = await chat.sendMention(uniqueText(data.messagePrefix, profile, 'Discussion Mention'), person);
                expectRecipients(mention);
                expect(mention.notifiedUserIds).toEqual([person.id]);
                await chat.reloadChat();
                await chat.selectChannel(data.channel);
                await chat.expectOwnMessage(message, { text, sender: automation, channelKey: data.channelKey });
                await expect(chat.messageRow(mention.id).locator('.chat-mention')).toHaveText(`@${person.name}`);

                // the case's own conversation is unchanged: still the one the case's Team Chat tab opens
                const { body } = await chat.api('GET', `/api/Chat/Cases/${caseId}/conversation`);
                expect(body.data.id).toBe(caseConversation.id);
                expect(body.data.participants.map(p => p.userName).sort()).toEqual(caseConversation.participants.map(p => p.userName).sort());

                // the name given to the discussion is what it is shown as
                await expect(chat.groupNameField()).toHaveValue(title);
                await expect(chat.thread.locator('.thread-title')).toHaveText(title);
            });
        });
    }
});
