const path = require('path');
const { test, expect } = require('@playwright/test');
const { caseTypeProfiles } = require('../../config/caseTypeProfiles');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { TeamChatSection } = require('../../pages/case/TeamChatSection');
const data = require('../../data/teamChatData.json');
const { ownRecordTracker } = require('../utils/ownRecords');
const { uniqueText, openDedicatedCase } = require('../utils/caseTypeSetup');

/**
 * Case > Team Chat smoke on the dedicated automation case of every case type (WCAB, Personal Injury, Civil, Employment
 * Law): the same screen and API on all four (verified in UAT, 2026-12-11), defined once and registered per case type
 * profile. Titles: '[<tag>] Team Chat - <scenario>'.
 *
 * NOTIFICATION SAFETY: tests that post or change anything run only where profile.teamChatWrite allows it AND the case
 * conversation's participants are the approved ones (checked before every action): the automation user alone, or
 * exactly profile.teamChatMembers (WCAB AE00116: UAT test accounts, approved by the project owner).
 * Groups, direct messages, participants, roles, @mentions and case discussions (with the one approved test participant):
 * teamChatGroups.spec.js.
 *
 * Data: every message a test sends carries a unique 'Test Automation Team Chat' text (attachments are tracked by id);
 * those not already deleted through the UI are deleted after the test through the app's own endpoint (a soft delete:
 * the thread keeps a 'This message was deleted' placeholder). Conversation settings a test changes (pin, mute, archive,
 * unread, name, who can post) are put back after the test, also when it fails.
 */
function defineTeamChat(profile) {
    const T = (title) => `[${profile.tag}] Team Chat - ${title} @smoke`;
    const text = (label) => uniqueText(data.messagePrefix, profile, label);
    const blocked = `Blocked for notification safety: writing to the ${profile.label} automation case conversation is not approved (profile.teamChatWrite=false)`;

    // The participants are the approved ones: exactly profile.teamChatMembers, or else the automation user alone
    const gate = (chat) => (profile.teamChatMembers
        ? chat.expectApprovedMembers(profile.teamChatMembers)
        : chat.expectOnlyParticipant(data.automationUser));

    const messages = ownRecordTracker({ kind: 'Team Chat message', createApi: /\/api\/Chat\/Conversations\/\d+\/messages$/, marker: data.messagePrefix,
        deletePath: (id) => `/api/Chat/Messages/${id}`, deleteParams: {} });
    let changed = null;          // { chat, snapshot } of a test that may change the conversation's settings

    const openTeamChat = async (page) => {
        const caseTabs = new CaseTabs(page);
        const chat = new TeamChatSection(page);
        const caseId = await openDedicatedCase(page, profile);
        await chat.open(caseTabs);
        await chat.expectCaseConversation(caseId, data.automationUser);
        return { chat, caseTabs, caseId };
    };

    // Opens the conversation for a write test: safety gate, settings snapshot, the test channel selected
    const openForWrite = async (page) => {
        const opened = await openTeamChat(page);
        gate(opened.chat);
        changed = { chat: opened.chat, snapshot: opened.chat.snapshot() };
        await opened.chat.selectChannel(data.channel);
        return opened;
    };

    const reopen = async (chat, caseTabs, channel = data.channel) => {
        await chat.reopen(caseTabs);
        gate(chat);
        await chat.selectChannel(channel);
    };

    const own = { sender: data.automationUser, channelKey: data.channelKey };

    test.describe(`[${profile.tag}] ${profile.label} Team Chat`, () => {
        // the Details pane shows next to the thread from 1920px
        test.use({ viewport: { width: 1920, height: 1080 } });

        test.beforeEach(async ({ page }) => {
            changed = null;
            messages.attach(page);
        });

        test.afterEach(async ({ page }) => {
            if (changed) await changed.chat.restore(changed.snapshot);
            await messages.cleanup(page);
        });

        // ---- 1. Conversation loading and navigation (read-only: every case type) ------------------------------

        test.describe('Conversation loading and navigation', () => {
            test(T('Open Case Conversation'), async ({ page }) => {
                const { chat } = await openTeamChat(page);
                // the participants are the approved ones (what the write tests rely on)
                if (profile.teamChatWrite) gate(chat);
            });

            test(T('Conversation Details'), async ({ page }) => {
                const { chat } = await openTeamChat(page);
                await chat.expectDetails({ caseType: profile.label, automationUser: data.automationUser });
            });

            test(T('Channel Navigation'), async ({ page }) => {
                const { chat } = await openTeamChat(page);
                for (const channel of [...TeamChatSection.CHANNELS.slice(1), TeamChatSection.CHANNELS[0]]) {
                    await chat.selectChannel(channel);
                    for (const other of TeamChatSection.CHANNELS.filter(c => c !== channel)) {
                        await expect(chat.channelButton(other)).not.toHaveClass(/\b(active|selected)\b/);
                    }
                }
            });
        });

        // ---- Write tests: only on a conversation whose only participant is the automation user ----------------

        test.describe('Messages', () => {
            test.skip(!profile.teamChatWrite, blocked);

            test(T('Send Message'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const body = text('Message');
                const message = await chat.sendMessage(body);
                await chat.expectOwnMessage(message, { text: body, ...own });
                await reopen(chat, caseTabs);
                await chat.expectOwnMessage(message, { text: body, ...own });
                // the case chat search finds it
                await chat.searchFor(body);
            });

            test(T('Send Multiple Messages In Order'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const sent = [];
                for (const n of [1, 2, 3]) {
                    const body = text(`Message ${n}`);
                    sent.push({ message: await chat.sendMessage(body), body });
                }
                await chat.expectOrder(sent.map(s => s.message));
                await reopen(chat, caseTabs);
                await chat.expectOrder(sent.map(s => s.message));
                for (const { message, body } of sent) await chat.expectOwnMessage(message, { text: body, ...own });
            });

            test(T('Messages Stay In Their Channel'), async ({ page }) => {
                test.setTimeout(240000);
                const { chat, caseTabs } = await openForWrite(page);
                const sent = {};
                for (const channel of TeamChatSection.CHANNELS) {
                    await chat.selectChannel(channel);
                    const message = await chat.sendMessage(text(`${channel} Channel`));
                    expect(message.caseChannelId).toBe(chat.channel(channel).id);
                    sent[channel] = message;
                }
                const expectIsolated = async () => {
                    for (const channel of TeamChatSection.CHANNELS) {
                        await chat.selectChannel(channel);
                        await expect(chat.messageRow(sent[channel].id)).toHaveCount(1);
                        for (const other of TeamChatSection.CHANNELS.filter(c => c !== channel)) {
                            await expect(chat.messageRow(sent[other].id)).toHaveCount(0);
                        }
                    }
                };
                await expectIsolated();
                await reopen(chat, caseTabs);
                await expectIsolated();
            });

            test(T('Reply to Message'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const parentText = text('Message To Reply');
                const parent = await chat.sendMessage(parentText);
                const replyText = text('Reply');
                const reply = await chat.replyTo(parent, parentText, replyText);
                await chat.expectOwnMessage(reply, { text: replyText, ...own });
                await reopen(chat, caseTabs);
                await chat.expectReply(reply, parent, parentText, replyText);
                await chat.expectOrder([parent, reply]);
            });

            test(T('Edit Message'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const original = text('Message');
                const message = await chat.sendMessage(original);
                const edited = text('Message Edited');
                await chat.editMessage(message, edited);
                await reopen(chat, caseTabs);
                await expect(chat.messageRow(message.id).locator('.msg-body')).toHaveText(edited);
                await expect(chat.messageRow(message.id)).toContainText('Edited');
                await chat.expectEditHistory(message, original, edited);
            });

            test(T('Delete and Restore Message'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const body = text('Message To Delete');
                const message = await chat.sendMessage(body);
                await chat.deleteMessage(message, body);
                messages.untrack(message.id);
                await reopen(chat, caseTabs);
                await chat.expectDeleted(message, body);
                // Restore (admins) shows the content again for audit; the message stays deleted
                await chat.restoreMessage(message, body);
                await reopen(chat, caseTabs);
                await chat.expectRestored(message, body);
            });

            test(T('Long Message and Special Characters'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const special = `${text('Special')} ${data.specialCharacters}`;
                const long = `${text('Long')} ${data.longMessageWords.repeat(data.longMessageRepeat).trim()}`;
                const specialMessage = await chat.sendMessage(special);
                const longMessage = await chat.sendMessage(long);
                await chat.expectOwnMessage(specialMessage, { text: special, ...own });
                await chat.expectLongMessage(longMessage, long);
                await reopen(chat, caseTabs);
                await chat.expectOwnMessage(specialMessage, { text: special, ...own });
                await chat.expectLongMessage(longMessage, long);
            });

            test(T('Empty Message Cannot Be Sent'), async ({ page }) => {
                const { chat } = await openForWrite(page);
                await chat.expectCannotSend('');
                await chat.expectCannotSend('   ');
            });
        });

        test.describe('Reactions', () => {
            test.skip(!profile.teamChatWrite, blocked);

            test(T('Add and Remove Reaction'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const message = await chat.sendMessage(text('Message To React'));
                await chat.addReaction(message, data.reaction);
                await reopen(chat, caseTabs);
                await chat.expectOwnReaction(message, data.reaction);
                await chat.removeReaction(message, data.reaction);
                await reopen(chat, caseTabs);
                await expect(chat.reactionChip(message, data.reaction)).toHaveCount(0);
            });
        });

        test.describe('Attachments', () => {
            test.skip(!profile.teamChatWrite, blocked);

            for (const attachment of data.attachments) {
                test(T(`Upload ${attachment.label} Attachment`), async ({ page }) => {
                    test.setTimeout(180000);
                    const file = path.resolve(attachment.file);
                    const { chat, caseTabs } = await openForWrite(page);
                    const message = await chat.sendAttachment(file, attachment.name);
                    messages.track(message.id);           // an attachment message has no text marker
                    await chat.expectOwnMessage(message, own);
                    await reopen(chat, caseTabs);
                    await chat.expectAttachment(message, attachment.name, path.extname(attachment.name).slice(1));
                    await chat.expectSharedFile(attachment.name);
                    if (/\.(png|jpe?g|gif|webp)$/i.test(attachment.name)) await chat.previewAndDownloadImage(message, file, attachment.name);
                    else await chat.downloadAttachment(message, file, attachment.name);
                    await chat.deleteMessage(message, attachment.name);
                    messages.untrack(message.id);
                    await reopen(chat, caseTabs);
                    await chat.expectDeleted(message, attachment.name);
                });
            }

            test(T('Invalid Attachments Are Rejected'), async ({ page }) => {
                const { chat } = await openForWrite(page);
                for (const rejected of data.rejectedAttachments) {
                    const buffer = rejected.sizeMB ? Buffer.alloc(rejected.sizeMB * 1024 * 1024, 1) : Buffer.from(rejected.content);
                    await chat.expectAttachmentRejected({ name: rejected.name, mimeType: 'application/octet-stream', buffer }, rejected.notice);
                }
            });
        });

        test.describe('Conversation actions and settings', () => {
            test.skip(!profile.teamChatWrite, blocked);

            test(T('Pin and Unpin Conversation'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                await chat.conversationAction('Pin conversation', 'Unpin conversation', 'preferences', { isPinned: true });
                await expect(chat.conversationItem()).toHaveClass(/\bpinned\b/);
                await reopen(chat, caseTabs);
                expect(chat.conversation.isPinned).toBe(true);
                await expect(chat.detailsButton('Unpin conversation')).toBeVisible();
                await chat.filterList('Pinned');
                await expect(chat.conversationItem()).toBeVisible();
                await chat.filterList('All');
                await chat.conversationAction('Unpin conversation', 'Pin conversation', 'preferences', { isPinned: false });
                await expect(chat.conversationItem()).not.toHaveClass(/\bpinned\b/);
                await reopen(chat, caseTabs);
                expect(chat.conversation.isPinned).toBe(false);
            });

            test(T('Mute and Unmute Conversation'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                await chat.conversationAction('Mute conversation', 'Unmute conversation', 'preferences', { isMuted: true });
                await reopen(chat, caseTabs);
                expect(chat.conversation.isMuted).toBe(true);
                await expect(chat.detailsButton('Unmute conversation')).toBeVisible();
                await chat.conversationAction('Unmute conversation', 'Mute conversation', 'preferences', { isMuted: false });
                await reopen(chat, caseTabs);
                expect(chat.conversation.isMuted).toBe(false);
            });

            test(T('Archive and Unarchive Conversation'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                await chat.conversationAction('Archive conversation', 'Unarchive conversation', 'preferences', { isArchived: true });
                // an archived conversation leaves the All list; after a reload the case tab no longer opens it
                // ('hidden from your inbox until you restore them'); it is listed under Archived
                await expect(chat.conversationItem()).toHaveCount(0);
                await chat.reopen(caseTabs, { thread: false });
                expect(chat.conversation.isArchived).toBe(true);
                await expect(chat.thread).toHaveCount(0);
                await expect(chat.conversationItem()).toHaveCount(0);
                await chat.filterList('Archived');
                await expect(chat.conversationItem()).toBeVisible();
                gate(chat);
                await chat.listItemAction('Unarchive', { isArchived: false });
                await expect(chat.conversationItem()).toHaveCount(0);
                // restored: the case tab opens the conversation again
                await reopen(chat, caseTabs);
                expect(chat.conversation.isArchived).toBe(false);
                await expect(chat.conversationItem()).toBeVisible();
            });

            test(T('Mark Conversation Unread and Read'), async ({ page }) => {
                const { chat } = await openForWrite(page);
                await chat.conversationAction('Mark as unread', 'Mark as read', 'mark-unread');
                await expect(chat.conversationItem()).toHaveClass(/\bunread\b/);
                await chat.conversationAction('Mark as read', 'Mark as unread', 'mark-read');
                await expect(chat.conversationItem()).not.toHaveClass(/\bunread\b/);
            });

            test(T('Change Who Can Post'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const { default: initial, test: changedTo } = data.postPermission;
                expect(chat.conversation.postPermission, 'the case conversation does not start with All members').toBe(initial.value);
                await chat.expectPostPermission(initial.label);
                await chat.setPostPermission(changedTo.label, changedTo.value);
                await reopen(chat, caseTabs);
                expect(chat.conversation.postPermission).toBe(changedTo.value);
                await chat.expectPostPermission(changedTo.label);
                // the automation user is an admin: still allowed to post
                await expect(chat.compose).toBeEditable();
                await chat.setPostPermission(initial.label, initial.value);
                await reopen(chat, caseTabs);
                await chat.expectPostPermission(initial.label);
            });

            test(T('Rename Case Conversation'), async ({ page }) => {
                const { chat, caseTabs } = await openForWrite(page);
                const name = text('Rename').slice(0, 80);          // the Group name field takes 80 characters
                await chat.renameConversation(name);
                await reopen(chat, caseTabs);
                expect(chat.conversation.title).toBe(name);
                // the saved name is what the Group name field shows
                await expect(chat.groupNameField()).toHaveValue(name);
            });
        });
    });
}

for (const profile of Object.values(caseTypeProfiles)) defineTeamChat(profile);
