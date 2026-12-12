const fs = require('fs');
const { expect } = require('@playwright/test');

const pathOf = (r) => new URL(r.url()).pathname;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Case > Team Chat tab (verified in UAT, 2026-12-11; same screen and API on all four case types). Every case has ONE case
 * conversation ('Case discussion', created by the app when the case's chat is first opened) with the channels
 * General, Discovery, Medical, Settlement and Trial Prep. Its participants come from the case: on WCAB AE00116 they are
 * real firm users, on the Personal Injury / Civil / Employment Law automation cases only the automation user (Admin).
 *
 * Messages (/api/Chat/...): send POST Conversations/<id>/messages (parentMessageId for a reply), edit PUT Messages/<id>
 * (15 minute window, then 'Edited' opens the edit history), delete DELETE Messages/<id> (soft delete: 'This message was
 * deleted'), Restore (admins) POST Messages/<id>/restore (shows the content again for audit; the message stays
 * deleted), reactions POST/DELETE Messages/<id>/reactions. Attachments: choosing files uploads (POST
 * Attachments/upload) and sends them at once; the type, size (25 MB) and empty-file checks run in the browser.
 * Conversation: pin / mute / archive (PUT Conversations/<id>/preferences, per user), mark as unread / read, group name
 * and 'Who can post' (PUT Conversations/<id>).
 *
 * NOTIFICATION SAFETY: every action that posts or changes the conversation first requires its participants to be
 * among the allowed ones (expectOnlyParticipant / allowParticipants, then assertSafe) and refuses otherwise. On a
 * case conversation that is the automation user alone; on the groups and direct messages of TeamChatGroups, the
 * automation user and the approved test participant.
 *
 * The same thread and Details pane also make up the full Team Chat page (/dashboard/chat): useRoot switches to it.
 */
class TeamChatSection {
    static CHANNELS = ['General', 'Discovery', 'Medical', 'Settlement', 'Trial Prep'];

    constructor(page) {
        this.page = page;
        this.useRoot(page.getByRole('tabpanel', { name: /Team Chat/ }));
        this.conversation = null;
        this.safeParticipants = null;
        this.session = {};
        page.on('request', (request) => {
            const h = request.headers();
            if (h.authorization && /\/api\//.test(request.url())) {
                this.session.auth = h.authorization;
                this.session.origin = new URL(request.url()).origin;
            }
            if (h.firmid) this.session.firmId = h.firmid;
        });
        page.on('response', async (response) => {
            if (response.request().method() !== 'GET' || !/\/api\/Chat\/Cases\/\d+\/conversation$/.test(pathOf(response))) return;
            try { this.conversation = (await response.json()).data; } catch { /* page closed */ }
        });
    }

    /** The element holding the conversation list, thread and Details pane (the case tab or the Team Chat page). */
    useRoot(root) {
        this.root = root;
        this.thread = root.locator('.chat-thread-pane');
        this.details = root.locator('.chat-details-pane');
        this.compose = root.locator('textarea.compose-input');
        this.sendBtn = root.locator('button[title="Send message"]');
        this.attachBtn = root.locator('button[title="Attach files"]');
        this.fileInput = root.locator('input[type=file]');
        this.search = root.getByPlaceholder('Search this case...');
    }

    // ---- loading and navigation ---------------------------------------------------------------------------------

    waitForConversation() {
        return this.page.waitForResponse(r => r.request().method() === 'GET' && /\/api\/Chat\/Cases\/\d+\/conversation$/.test(pathOf(r)) && r.ok(), { timeout: 60000 });
    }

    async open(caseTabs) {
        const loaded = this.waitForConversation();
        await caseTabs.open('teamChat');
        await loaded;
        await expect(this.thread).toBeVisible();
        await expect(this.compose).toBeVisible();
    }

    // thread: false when the case conversation is not opened by itself (archived: hidden until restored)
    async reopen(caseTabs, { thread = true } = {}) {
        const loaded = this.waitForConversation();
        await this.page.reload();
        await caseTabs.open('teamChat');
        await loaded;
        if (thread) await expect(this.thread).toBeVisible();
    }

    /**
     * The case's own conversation is shown: it belongs to the case open in the browser, carries the case name, is a case
     * discussion with the five channels, and lists the automation user ('You', Admin) among its participants.
     */
    async expectCaseConversation(caseId, automationUser) {
        expect(this.conversation, 'case conversation not loaded').toBeTruthy();
        expect(this.conversation.caseId).toBe(caseId);
        expect(this.conversation.participants.map(p => p.userName)).toContain(automationUser);
        expect(this.conversation.participants.length).toBe(this.conversation.participantCount);
        await expect(this.thread).toContainText(this.conversation.caseName);
        await expect(this.thread).toContainText('Case discussion');
        for (const channel of TeamChatSection.CHANNELS) {
            await expect(this.channelButton(channel)).toBeVisible();
        }
        await expect(this.root.getByText(`${this.conversation.participantCount} members`, { exact: false }).first()).toBeVisible();
        await expect(this.root.getByText(automationUser).filter({ hasText: 'You' }).first()).toBeVisible();
    }

    /** Details pane: the case (number and type), who started the conversation, its participants and its actions. */
    async expectDetails({ caseType, automationUser }) {
        await expect(this.details).toBeVisible();
        await expect(this.details).toContainText('Case conversation');
        const about = this.details.locator('section').filter({ hasText: 'About' });
        await expect(about).toContainText(this.conversation.caseName);
        await expect(about).toContainText(this.conversation.caseNumber);
        await expect(about).toContainText(caseType);
        await expect(about).toContainText(automationUser);
        const participants = this.details.locator('section').filter({ hasText: 'Participants' });
        await expect(participants).toContainText(String(this.conversation.participantCount));
        for (const p of this.conversation.participants) await expect(participants).toContainText(p.userName);
        for (const action of ['Pin conversation', 'Mute conversation', 'Archive conversation']) {
            await expect(this.detailsButton(action)).toBeVisible();
        }
    }

    channelButton(channel) {
        return this.root.getByRole('button', { name: channel, exact: true });
    }

    channel(name) {
        const channel = this.conversation.channels.find(c => c.displayName === name);
        expect(channel, `channel ${name} not in the conversation`).toBeTruthy();
        return channel;
    }

    isChannelLoad(r, channelId) {
        const url = new URL(r.url());
        return r.request().method() === 'GET' && url.pathname.endsWith(`/api/Chat/Conversations/${this.conversation.id}/messages`)
            && url.searchParams.get('channelId') === String(channelId);
    }

    /** Selects a channel: the button becomes active and that channel's messages are loaded. */
    async selectChannel(name) {
        const button = this.channelButton(name);
        if (!/\b(active|selected)\b/.test(await button.getAttribute('class') || '')) {
            const { id } = this.channel(name);
            const [response] = await Promise.all([
                this.page.waitForResponse(r => this.isChannelLoad(r, id)),
                button.click(),
            ]);
            expect(response.ok(), `messages of ${name} not loaded`).toBeTruthy();
        }
        await expect(button).toHaveClass(/\b(active|selected)\b/);
    }

    conversationItem() {
        return this.root.locator('.conversation-item').filter({ hasText: this.conversation.caseName });
    }

    async filterList(filter) {
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'GET' && pathOf(r).endsWith('/api/Chat/Conversations')
                && new URL(r.url()).searchParams.get('filter') === filter.toLowerCase()),
            // the filter's name carries its count when there is one, e.g. 'Pinned 1'
            this.root.getByRole('button', { name: new RegExp(`^\\s*${filter}(\\s+\\d+)?\\s*$`) }).click(),
        ]);
        expect(response.ok()).toBeTruthy();
    }

    /** The list item's 'More actions' menu (e.g. 'Unarchive' under Archived); the preference request succeeds. */
    async listItemAction(action, sent) {
        this.assertSafe();
        const item = this.conversationItem();
        await item.hover();
        await item.locator('button[title="More actions"]').click();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'PUT' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}/preferences`)),
            item.locator('.conv-menu button').filter({ hasText: new RegExp(`^\\s*${escapeRe(action)}\\s*$`) }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `${action} failed`).toBeTruthy();
        expect(response.request().postDataJSON()).toEqual(sent);
    }

    async searchFor(text) {
        await this.search.fill(text);
        const hit = this.root.locator('.search-hit').filter({ hasText: text });
        await expect(hit).toHaveCount(1);
        // a hit is labelled with its conversation's title (the case number when the conversation was created: on WCAB
        // AE00116 it is still 'AE00116' while the case number is now AE00147)
        await expect(hit).toContainText(this.conversation.title);
        await this.search.fill('');
    }

    // ---- safety -------------------------------------------------------------------------------------------------

    // Safety gate before any post or change: nobody but the automation user would see (or be notified of) it
    expectOnlyParticipant(automationUser) {
        expect(this.conversation, 'case conversation not loaded').toBeTruthy();
        const names = this.conversation.participants.map(p => p.userName);
        expect(names, `UNSAFE: the case conversation has other participants; nothing is posted (${names.join(', ')})`).toEqual([automationUser]);
        this.safeParticipants = [automationUser];
    }

    // Safety gate for a conversation with approved members: exactly these people, nobody else
    expectApprovedMembers(names) {
        expect(this.conversation, 'case conversation not loaded').toBeTruthy();
        const present = this.conversation.participants.map(p => p.userName).sort();
        expect(present, `UNSAFE: the case conversation's participants are not the approved ones; nothing is posted`).toEqual([...names].sort());
        this.safeParticipants = [...names];
    }

    // Every participant (now and on every later action) must be one of these
    allowParticipants(names) {
        expect(this.conversation, 'conversation not loaded').toBeTruthy();
        const present = this.conversation.participants.map(p => p.userName);
        expect(present.filter(n => !names.includes(n)), `UNSAFE: the conversation has participants who are not approved; nothing is posted (${present.join(', ')})`).toEqual([]);
        this.safeParticipants = [...names];
    }

    assertSafe() {
        expect(this.safeParticipants, 'the participants must be checked before posting to the conversation').toBeTruthy();
        const present = this.conversation.participants.map(p => p.userName);
        expect(present.filter(n => !this.safeParticipants.includes(n)), `UNSAFE: unapproved participants (${present.join(', ')})`).toEqual([]);
    }

    /** The other participants (evidence of why write tests are blocked on a conversation). */
    otherParticipants(automationUser) {
        return this.conversation.participants.map(p => p.userName).filter(n => n !== automationUser);
    }

    // ---- messages -----------------------------------------------------------------------------------------------

    messageRow(id) {
        return this.root.locator(`#chat-msg-${id}`);
    }

    isMessagePost(r) {
        return r.request().method() === 'POST' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}/messages`);
    }

    async postCompose(text) {
        await this.compose.fill(text);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => this.isMessagePost(r)),
            this.sendBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `message send failed: ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect(body.data.body).toBe(text);
        await expect(this.compose).toHaveValue('');
        return body.data;
    }

    /** Sends a text message in the selected channel; returns the saved message. */
    async sendMessage(text) {
        this.assertSafe();
        const message = await this.postCompose(text);
        await expect(this.messageRow(message.id)).toContainText(text);
        return message;
    }

    /** Replies to a message; the reply quotes its sender and text. */
    async replyTo(parent, parentText, text) {
        this.assertSafe();
        const row = this.messageRow(parent.id);
        await row.hover();
        await row.locator('button[title="Reply"]').click();
        await expect(this.thread).toContainText(`Replying to ${parent.senderName}`);
        await expect(this.compose).toHaveAttribute('placeholder', 'Type a reply...');
        const reply = await this.postCompose(text);
        expect(reply.parentMessageId).toBe(parent.id);
        await this.expectReply(reply, parent, parentText, text);
        return reply;
    }

    async expectReply(reply, parent, parentText, text) {
        const row = this.messageRow(reply.id);
        await expect(row.locator('.msg-body')).toHaveText(text);
        const quote = row.locator('button.reply-quote');
        await expect(quote).toContainText(parent.senderName);
        await expect(quote).toContainText(parentText);
    }

    /** The messages are shown in this order in the thread. */
    async expectOrder(messages) {
        const positions = [];
        for (const m of messages) {
            await expect(this.messageRow(m.id)).toHaveCount(1);
            positions.push(await this.messageRow(m.id).evaluate(e => [...document.querySelectorAll('[id^="chat-msg-"]')].indexOf(e)));
        }
        expect(positions, 'messages out of order').toEqual([...positions].sort((a, b) => a - b));
    }

    /**
     * The own message is shown as sent by the automation user (own row), with its time, 'Sent' status and text;
     * sender and channel are checked on the saved message.
     */
    async expectOwnMessage(message, { text, sender, channelKey }) {
        expect(message.senderName).toBe(sender);
        expect(message.channelKey).toBe(channelKey);
        const row = this.messageRow(message.id);
        await expect(row).toHaveCount(1);
        await expect(row).toHaveClass(/\bown\b/);
        if (text) await expect(row.locator('.msg-body')).toHaveText(text);
        await expect(row.locator('.msg-time')).toHaveAttribute('title', /\d{4}, \d{1,2}:\d{2} (AM|PM)/);
        await expect(row.locator('.msg-status')).toHaveAttribute('title', /Sent|Read|Delivered/);
    }

    /** An empty or blank message cannot be sent: the send button stays disabled (nothing is typed to others). */
    async expectCannotSend(text) {
        this.assertSafe();
        await this.compose.fill(text);
        await expect(this.sendBtn).toBeDisabled();
        await this.compose.fill('');
    }

    async editMessage(message, text) {
        this.assertSafe();
        const row = this.messageRow(message.id);
        await row.hover();
        await row.locator('button[title="Edit message"]').click();
        await row.locator('textarea.edit-input').fill(text);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'PUT' && pathOf(r).endsWith(`/api/Chat/Messages/${message.id}`)),
            row.locator('button.edit-btn', { hasText: 'Save' }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'message edit failed').toBeTruthy();
        expect(body.data.body).toBe(text);
        await expect(row.locator('.msg-body')).toHaveText(text);
        await expect(row).toContainText('Edited');
    }

    /** 'Edited' opens the edit history: the text before and after the edit. */
    async expectEditHistory(message, before, after) {
        const row = this.messageRow(message.id);
        await row.locator('button.edited-label').click();
        const dialog = this.page.getByRole('dialog').filter({ hasText: 'Edit history' });
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText(message.senderName);
        await expect(dialog.getByText(/^\s*before\s*$/i)).toBeVisible();
        await expect(dialog.getByText(before, { exact: true })).toBeVisible();
        await expect(dialog.getByText(/^\s*after\s*$/i)).toBeVisible();
        await expect(dialog.getByText(after, { exact: true })).toBeVisible();
        await this.page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
    }

    // text: the message's current text (or file name), which must no longer be shown
    async deleteMessage(message, text) {
        this.assertSafe();
        const row = this.messageRow(message.id);
        await row.hover();
        await row.locator('button[title="Delete message"]').click();
        const dialog = this.page.getByRole('alertdialog').filter({ hasText: 'Delete this message?' });
        await expect(dialog).toBeVisible();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && pathOf(r).endsWith(`/api/Chat/Messages/${message.id}`)),
            dialog.getByRole('button', { name: /Proceed/ }).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, 'message delete failed').toBeTruthy();
        await this.expectDeleted(message, text);
    }

    // A deleted message stays in the thread as a placeholder (an admin can restore it)
    async expectDeleted(message, text) {
        const row = this.messageRow(message.id);
        await expect(row).toContainText('This message was deleted');
        await expect(row).not.toContainText(text);
        await expect(row.locator('.doc-card, .image-thumb')).toHaveCount(0);
    }

    /** Restore (admins): the deleted message's content is shown again for audit, still marked deleted. */
    async restoreMessage(message, text) {
        this.assertSafe();
        const row = this.messageRow(message.id);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && pathOf(r).endsWith(`/api/Chat/Messages/${message.id}/restore`)),
            row.getByRole('button', { name: 'Restore' }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'message restore failed').toBeTruthy();
        expect(body.data.body).toBe(text);
        await this.expectRestored(message, text);
    }

    async expectRestored(message, text) {
        const row = this.messageRow(message.id);
        await expect(row.locator('.msg-body')).toHaveText(text);
        await expect(row.locator('.deleted-note')).toHaveText('This message was deleted');
        await expect(row.getByRole('button', { name: 'Restore' })).toHaveCount(0);
    }

    /** A long message is collapsed behind 'Read more' and expands to its full text. */
    async expectLongMessage(message, text) {
        const row = this.messageRow(message.id);
        await expect(row.locator('.msg-body')).toHaveClass(/msg-body--collapsed/);
        await row.getByRole('button', { name: 'Read more' }).click();
        await expect(row.locator('.msg-body')).not.toHaveClass(/msg-body--collapsed/);
        await expect(row.locator('.msg-body')).toHaveText(text);
        await expect(row.getByRole('button', { name: 'Read less' })).toBeVisible();
    }

    // ---- reactions ----------------------------------------------------------------------------------------------

    reactionChip(message, emoji) {
        return this.messageRow(message.id).locator('button.reaction').filter({ hasText: emoji });
    }

    async addReaction(message, emoji) {
        this.assertSafe();
        const row = this.messageRow(message.id);
        await row.hover();
        await row.locator('button[title="Add reaction"]').click();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && pathOf(r).endsWith(`/api/Chat/Messages/${message.id}/reactions`)),
            this.page.locator(`.reaction-picker button[title="${emoji}"]`).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, 'reaction failed').toBeTruthy();
        await this.expectOwnReaction(message, emoji);
    }

    async expectOwnReaction(message, emoji) {
        const chip = this.reactionChip(message, emoji);
        await expect(chip).toHaveCount(1);
        await expect(chip).toHaveClass(/\bmine\b/);
        await expect(chip.locator('strong')).toHaveText('1');
    }

    /** The chip lists who reacted; the own entry ('Click to remove') removes the reaction. */
    async removeReaction(message, emoji) {
        this.assertSafe();
        await this.reactionChip(message, emoji).click();
        const panel = this.page.locator('.reaction-hover').filter({ hasText: emoji });
        await expect(panel.locator('.reaction-hover__row.mine')).toContainText('You');
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && pathOf(r).endsWith(`/api/Chat/Messages/${message.id}/reactions`)),
            panel.locator('.reaction-hover__row.mine').click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, 'reaction removal failed').toBeTruthy();
        expect(new URL(response.url()).searchParams.get('emojiCode')).toBe(emoji);
        await expect(this.reactionChip(message, emoji)).toHaveCount(0);
    }

    // ---- attachments --------------------------------------------------------------------------------------------

    /** Sends a file (choosing it uploads and sends at once); returns the saved message. */
    async sendAttachment(file, fileName) {
        this.assertSafe();
        const [chooser] = await Promise.all([this.page.waitForEvent('filechooser'), this.attachBtn.click()]);
        const [upload, response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && /\/api\/Chat\/Attachments\/upload$/.test(pathOf(r)), { timeout: 60000 }),
            this.page.waitForResponse(r => this.isMessagePost(r), { timeout: 60000 }),
            chooser.setFiles(file),
        ]);
        const uploaded = (await upload.json()).data;
        expect(uploaded.fileName).toBe(fileName);
        expect(uploaded.fileSizeBytes).toBe(fs.statSync(file).size);
        expect(uploaded.scanStatusLabel, 'attachment did not pass the malware scan').toBe('Clean');
        const body = await response.json();
        expect(response.ok() && body.succeeded, `attachment message failed: ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect(response.request().postDataJSON().attachmentIds).toEqual([uploaded.id]);
        await this.expectAttachment(body.data, fileName, uploaded.fileExtension);
        return body.data;
    }

    /** An image is shown as a thumbnail, any other file as a document card with its name, type and size. */
    async expectAttachment(message, fileName, extension) {
        const row = this.messageRow(message.id);
        if (/^(png|jpe?g|gif|webp|bmp)$/i.test(extension)) {
            await expect(row.locator('button.image-thumb')).toHaveAttribute('title', fileName);
            await expect(row.locator(`img[alt="${fileName}"]`)).toBeVisible();
        } else {
            await expect(row.locator('.doc-card__name')).toHaveText(fileName);
            await expect(row.locator('.doc-card__sub')).toContainText(extension.toUpperCase());
        }
    }

    /** The file is listed under the Details pane's Shared files. */
    async expectSharedFile(fileName) {
        await expect(this.details.locator('.file-list .file-row').filter({ hasText: fileName }).first()).toBeVisible();
    }

    /** Downloads the attachment; the browser receives the same file. */
    async downloadAttachment(message, file, fileName) {
        const button = this.messageRow(message.id).locator(`button.doc-card__action[title="Download ${fileName}"]`);
        const [download] = await Promise.all([this.page.waitForEvent('download'), button.click()]);
        await this.expectDownloaded(download, file, fileName);
    }

    /** An image opens in the preview with its name; Download there saves the same file; Close returns. */
    async previewAndDownloadImage(message, file, fileName) {
        await this.messageRow(message.id).locator('button.image-thumb').click();
        const viewer = this.root.locator('.image-lightbox');
        await expect(viewer).toBeVisible();
        await expect(viewer).toContainText(fileName);
        const image = viewer.locator(`img[alt="${fileName}"]`);
        await expect(image).toBeVisible();
        expect(await image.evaluate(img => img.complete && img.naturalWidth > 0), 'preview image did not load').toBeTruthy();
        const [download] = await Promise.all([this.page.waitForEvent('download'), viewer.locator('button[title="Download"]').click()]);
        await this.expectDownloaded(download, file, fileName);
        await viewer.locator('button[title="Close"]').click();
        await expect(viewer).toBeHidden();
    }

    async expectDownloaded(download, file, fileName) {
        expect(download.suggestedFilename()).toBe(fileName);
        expect(fs.readFileSync(await download.path()).equals(fs.readFileSync(file)), 'downloaded file differs from the upload').toBeTruthy();
    }

    /** A file the app does not accept is refused in the browser with a notice; nothing is uploaded or sent. */
    async expectAttachmentRejected(file, notice) {
        this.assertSafe();
        const posts = [];
        const onRequest = (r) => { if (r.method() === 'POST' && /\/api\/Chat\//.test(r.url())) posts.push(r.url()); };
        this.page.on('request', onRequest);
        try {
            await this.fileInput.setInputFiles(file, { timeout: 60000 });
            const alert = this.root.locator('.upload-notice');
            await expect(alert).toHaveText(notice);
            await alert.locator('button[title="Dismiss"]').click();
            await expect(alert).toBeHidden();
        } finally {
            this.page.off('request', onRequest);
        }
        expect(posts, `${file.name} was uploaded or sent`).toEqual([]);
    }

    // ---- conversation actions and settings ----------------------------------------------------------------------

    detailsButton(text) {
        return this.details.locator('button').filter({ hasText: new RegExp(`^\\s*${escapeRe(text)}\\s*$`) });
    }

    /** Clicks a Details pane action (e.g. 'Pin conversation'); the request succeeds and the button turns into `then`. */
    async conversationAction(action, then, api, sent) {
        this.assertSafe();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'PUT' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}/${api}`)),
            this.detailsButton(action).click(),
        ]);
        expect(response.ok() && (await response.json()).succeeded, `${action} failed`).toBeTruthy();
        if (sent) expect(response.request().postDataJSON()).toMatchObject(sent);
        await expect(this.detailsButton(then)).toBeVisible();
        await expect(this.thread.locator(`button[title="${then}"]`)).toBeVisible();
    }

    groupNameField() {
        return this.details.locator('input[placeholder="Group name"]');
    }

    postPermissionField() {
        return this.details.locator('label').filter({ hasText: 'Who can post' }).locator('select');
    }

    async updateConversation(sent, act) {
        this.assertSafe();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'PUT' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}`)),
            act(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'conversation update failed').toBeTruthy();
        expect(response.request().postDataJSON()).toEqual(sent);
        return body.data;
    }

    async renameConversation(name) {
        await this.groupNameField().fill(name);
        const saved = await this.updateConversation({ title: name }, () => this.details.getByRole('button', { name: 'Save' }).click());
        expect(saved.title).toBe(name);
    }

    async setPostPermission(label, value) {
        const saved = await this.updateConversation({ postPermission: value }, () => this.postPermissionField().selectOption({ label }));
        expect(saved.postPermission).toBe(value);
    }

    async expectPostPermission(label) {
        await expect(this.postPermissionField().locator('option:checked')).toHaveText(label);
    }

    // ---- restoring the conversation after a test ----------------------------------------------------------------

    async api(method, path, data) {
        const { auth, origin, firmId } = this.session;
        const response = await this.page.request.fetch(`${origin}${path}`, {
            method, data, headers: { authorization: auth, ...(firmId ? { firmid: firmId } : {}) },
        });
        return { response, body: await response.json().catch(() => ({})) };
    }

    /** The conversation's settings a test may change (pin, mute, archive, title, who can post). */
    snapshot() {
        const c = this.conversation;
        return { id: c.id, title: c.title, postPermission: c.postPermission, isPinned: c.isPinned, isMuted: c.isMuted, isArchived: c.isArchived };
    }

    /**
     * Puts the snapshot's settings back through the same requests the Details pane sends (only what differs), and
     * marks the conversation read; used after every changing test, so a failed step leaves nothing changed.
     */
    async restore(snapshot) {
        if (!snapshot || !this.session.auth) return;
        const base = `/api/Chat/Conversations/${snapshot.id}`;
        const { body } = await this.api('GET', base);
        const now = body.data;
        if (!now) { console.warn(`Team Chat conversation ${snapshot.id}: state not read, not restored`); return; }
        const prefs = {};
        for (const key of ['isPinned', 'isMuted', 'isArchived']) if (now[key] !== snapshot[key]) prefs[key] = snapshot[key];
        const fixes = [];
        for (const [key, value] of Object.entries(prefs)) fixes.push(['PUT', `${base}/preferences`, { [key]: value }]);
        if (now.title !== snapshot.title) fixes.push(['PUT', base, { title: snapshot.title }]);
        if (now.postPermission !== snapshot.postPermission) fixes.push(['PUT', base, { postPermission: snapshot.postPermission }]);
        if (now.unreadCount > 0) fixes.push(['PUT', `${base}/mark-read`, { conversationId: snapshot.id }]);
        for (const [method, path, data] of fixes) {
            const { response, body: result } = await this.api(method, path, data);
            if (!(response.ok() && result.succeeded)) console.warn(`Team Chat restore ${path} ${JSON.stringify(data)} failed: HTTP ${response.status()}`);
        }
    }
}

module.exports = { TeamChatSection };
