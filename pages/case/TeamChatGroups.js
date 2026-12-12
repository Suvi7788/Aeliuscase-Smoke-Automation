const { expect } = require('@playwright/test');
const { TeamChatSection } = require('./TeamChatSection');

const pathOf = (r) => new URL(r.url()).pathname;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Team Chat groups, direct messages and case discussions (verified in UAT, 2026-12-11). The full Team Chat page is
 * /dashboard/chat (/dashboard/chat/<id> for one conversation); its thread and Details pane are the ones of the case tab,
 * so the message methods of TeamChatSection are reused.
 *
 * - 'New message' (pencil) opens the people picker: Direct (clicking a person opens or creates the one direct
 *   conversation with them: POST Conversations/direct, the same id every time), Group (people + optional name,
 *   'Create group': POST Conversations/group) and Case (a group linked to a case: 'Create discussion', POST
 *   Conversations/group with caseId; from a case's Team Chat tab the case is preset). The creator is the group's Admin,
 *   the people picked are Members. Creating a group or discussion opens it on the Team Chat page.
 * - Details pane of a group: Group name + Save and 'Who can post' (PUT Conversations/<id>), Participants with 'Add'
 *   (POST Conversations/<id>/participants), 'Change role' (PUT .../participants/<userId>/role; 1 Member, 2 Moderator,
 *   3 Admin) and 'Remove from group' (DELETE .../participants/<userId>, after a 'Remove member' confirmation). Adding
 *   and removing post a system message ('X was added to the group.', 'X was removed from the group by Y.').
 * - Nothing can be deleted for everybody: 'Delete chat' only hides a conversation from one's own inbox, and only after
 *   leaving it; the last admin cannot leave ('Assign another admin before removing the last admin.').
 *
 * NOTIFICATION SAFETY: people are picked only from the approved test participants passed in; every post or change
 * first checks that the conversation's participants are the automation user and approved participants only.
 * Messages report who receives them (recipientUserIds) and who is notified of a mention (notifiedUserIds): the tests
 * check both.
 */
class TeamChatGroups extends TeamChatSection {
    static ROLES = { Member: 1, Moderator: 2, Admin: 3 };

    constructor(page, { automationUser, approved }) {
        super(page);
        this.automationUser = automationUser;
        this.approved = approved;                      // [{ id, name }]: the only people a test may add
        this.chatPage = page.locator('app-chat-page');
    }

    // ---- Team Chat page -----------------------------------------------------------------------------------------

    async openChatPage(id) {
        this.useRoot(this.chatPage);
        await this.page.goto(id ? `/dashboard/chat/${id}` : '/dashboard/chat');
        await expect(this.root.locator('button[title="New message"]')).toBeVisible({ timeout: 60000 });
        if (id) {
            await this.refresh(id);
            await expect(this.thread).toBeVisible();
        }
    }

    /** Reloads the page on the same conversation and re-reads it; the safety check runs again. */
    async reloadChat() {
        await this.openChatPage(this.conversation.id);
        this.assertSafe();
    }

    /** The conversation as the server has it now. */
    async refresh(id = this.conversation.id) {
        if (!this.session.auth) await this.page.waitForRequest(r => !!r.headers().authorization && /\/api\//.test(r.url()));
        const { response, body } = await this.api('GET', `/api/Chat/Conversations/${id}`);
        expect(response.ok() && body.succeeded, `conversation ${id} not readable: ${JSON.stringify(body.data)}`).toBeTruthy();
        this.conversation = body.data;
        return body.data;
    }

    async serverMessages() {
        const { body } = await this.api('GET', `/api/Chat/Conversations/${this.conversation.id}/messages?page=1&pageSize=100`);
        return body.data;
    }

    participant(name) {
        return this.conversation.participants.find(p => p.userName === name);
    }

    automationUserId() {
        const me = this.participant(this.automationUser);
        expect(me, 'the automation user is not a participant').toBeTruthy();
        return me.userId;
    }

    approvedPerson(person) {
        expect(this.approved.map(p => p.id), `UNSAFE: ${person.name} is not an approved test participant`).toContain(person.id);
    }

    listItem(title) {
        return this.root.locator('.conversation-item').filter({
            has: this.page.locator('.conv-title').filter({ hasText: new RegExp(`^\\s*${escapeRe(title)}\\s*$`) }),
        });
    }

    /**
     * Watches the requests that load a conversation into the thread and Details pane; settled() resolves once all of
     * them have been answered and none has started for a second (the chat's background polling is not counted).
     */
    watchConversationLoads() {
        const pending = new Set();
        let last = Date.now();
        const isLoad = (r) => r.method() === 'GET' && /\/api\/Chat\/Conversations\/\d+(\/(about|messages|attachments))?$/.test(new URL(r.url()).pathname);
        const onRequest = (r) => { if (isLoad(r)) { pending.add(r); last = Date.now(); } };
        const onDone = (r) => { pending.delete(r); };
        this.page.on('request', onRequest);
        this.page.on('requestfinished', onDone);
        this.page.on('requestfailed', onDone);
        return {
            settled: async () => {
                await expect.poll(() => pending.size === 0 && Date.now() - last >= 1000, { timeout: 30000, intervals: [250] }).toBe(true);
                this.page.off('request', onRequest);
                this.page.off('requestfinished', onDone);
                this.page.off('requestfailed', onDone);
            },
        };
    }

    // ---- creating conversations ---------------------------------------------------------------------------------

    picker() {
        return this.page.getByRole('dialog').filter({ has: this.page.locator('.people-picker__close') });
    }

    async openCompose(heading) {
        await this.root.locator('button[title="New message"]').click();
        await expect(this.picker()).toBeVisible();
        if (heading) await expect(this.picker()).toContainText(heading);
        return this.picker();
    }

    async selectMode(dialog, mode, heading) {
        await dialog.locator('button.people-picker__mode').filter({ hasText: new RegExp(`^\\s*${mode}\\s*$`) }).click();
        await expect(dialog.locator('button.people-picker__mode.active')).toHaveText(mode);
        await expect(dialog).toContainText(heading);
    }

    /** Finds the approved person by name: exactly one row matches. */
    async findPerson(dialog, person) {
        this.approvedPerson(person);
        await dialog.locator('input:not(.people-picker__group-name)').first().fill(person.name);
        const row = dialog.locator('button.people-row').filter({ hasText: person.name });
        await expect(row).toHaveCount(1);
        return row;
    }

    /**
     * Creates a group (caseName: a case discussion, from a case's Team Chat tab) with the approved person and a name;
     * the request carries exactly that person; the new conversation opens on the Team Chat page.
     */
    async createGroup({ title, person, caseId, caseName }) {
        const dialog = caseId
            ? await this.openCompose('New case discussion')
            : await this.openCompose();
        if (caseId) {
            await expect(dialog.locator('button.people-picker__mode.active')).toHaveText('Case');
            await expect(dialog).toContainText(caseName);
        } else {
            await this.selectMode(dialog, 'Group', 'New group');
        }
        const row = await this.findPerson(dialog, person);
        await row.click();
        await expect(row).toHaveClass(/\bselected\b/);
        // the people picked, as chips (a case discussion also shows its case as a chip)
        const chips = dialog.locator('.people-chip');
        await expect(caseName ? chips.filter({ hasNotText: caseName }) : chips).toHaveText([new RegExp(escapeRe(person.name))]);
        if (caseName) await expect(chips.filter({ hasText: caseName })).toHaveCount(1);
        await dialog.locator('input.people-picker__group-name').fill(title);
        const loads = this.watchConversationLoads();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && pathOf(r).endsWith('/api/Chat/Conversations/group')),
            dialog.getByRole('button', { name: caseId ? 'Create discussion' : 'Create group' }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `group not created: ${JSON.stringify(body.data)}`).toBeTruthy();
        const sent = response.request().postDataJSON();
        expect(sent.title).toBe(title);
        expect(sent.participantUserIds).toEqual([person.id]);
        if (caseId) expect(String(sent.caseId)).toBe(String(caseId));
        else expect(sent.caseId).toBeUndefined();
        this.conversation = body.data;
        this.useRoot(this.chatPage);
        await expect(this.page).toHaveURL(new RegExp(`/dashboard/chat/${body.data.id}$`));
        await expect(this.thread).toBeVisible();
        // the page opens the new conversation twice in quick succession; the second load resets the Details pane's
        // drafts (e.g. a group name being typed), so nothing is edited before the loads are over
        await loads.settled();
        return body.data;
    }

    /** Opens (or creates) the direct conversation with the approved person from 'New message' > Direct. */
    async openDirect(person) {
        const dialog = await this.openCompose('New message');
        await expect(dialog.locator('button.people-picker__mode.active')).toHaveText('Direct');
        const row = await this.findPerson(dialog, person);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && pathOf(r).endsWith('/api/Chat/Conversations/direct')),
            row.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'direct conversation not opened').toBeTruthy();
        expect(response.request().postDataJSON()).toEqual({ receiverUserId: person.id });
        this.conversation = body.data;
        await expect(dialog).toBeHidden();
        await expect(this.page).toHaveURL(new RegExp(`/dashboard/chat/${body.data.id}$`));
        return body.data;
    }

    // ---- what the page shows ------------------------------------------------------------------------------------

    async expectThreadHeader(title, kind) {
        await expect(this.thread.locator('.thread-title')).toHaveText(title);
        await expect(this.thread.locator('.thread-kind')).toHaveAttribute('data-kind', kind);
    }

    participantRow(name) {
        return this.details.locator('.participant-row').filter({
            has: this.page.locator('.participant-name').filter({ hasText: new RegExp(`^\\s*${escapeRe(name)}(\\s+You)?\\s*$`) }),
        });
    }

    /** Details > Participants lists exactly these people with these roles ([{ name, role }]). */
    async expectParticipantList(expected) {
        const section = this.details.locator('section').filter({ has: this.page.locator('.participant-list') });
        await expect(section.locator('.detail-count')).toHaveText(String(expected.length));
        await expect(section.locator('.participant-row')).toHaveCount(expected.length);
        for (const { name, role } of expected) {
            const row = this.participantRow(name);
            await expect(row).toHaveCount(1);
            await expect(row.locator('.role-select__trigger')).toHaveText(role);
        }
    }

    /** The server's participants are exactly these ([{ name, role }], role by label). */
    expectServerParticipants(expected) {
        const actual = this.conversation.participants.map(p => ({ name: p.userName, role: p.role })).sort((a, b) => a.name.localeCompare(b.name));
        const want = expected.map(e => ({ name: e.name, role: TeamChatGroups.ROLES[e.role] })).sort((a, b) => a.name.localeCompare(b.name));
        expect(actual).toEqual(want);
        expect(this.conversation.participantCount).toBe(expected.length);
    }

    systemMessage(text) {
        return this.thread.getByText(text, { exact: true });
    }

    // ---- participants (admin) -----------------------------------------------------------------------------------

    addButton() {
        return this.details.locator('button.detail-add-btn');
    }

    async addParticipant(person) {
        this.approvedPerson(person);
        this.assertSafe();
        await this.addButton().click();
        const dialog = this.picker();
        await expect(dialog).toContainText('Add people');
        const row = await this.findPerson(dialog, person);
        await row.click();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'POST' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}/participants`)),
            dialog.getByRole('button', { name: 'Add to group' }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'participant not added').toBeTruthy();
        expect(response.request().postDataJSON()).toEqual({ userIds: [person.id] });
        expect(body.data.participants.map(p => p.userId)).toContain(person.id);
        this.conversation = body.data;
        await expect(dialog).toBeHidden();
        await expect(this.participantRow(person.name)).toHaveCount(1);
    }

    async removeParticipant(person) {
        this.assertSafe();
        await this.participantRow(person.name).locator('button[title="Remove from group"]').click();
        const confirm = this.page.getByRole('alertdialog').filter({ hasText: 'Remove member' });
        await expect(confirm).toContainText('Are you sure you want to remove this member from the group?');
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'DELETE' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}/participants/${person.id}`)),
            confirm.getByRole('button', { name: 'Confirm' }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded && body.data === true, `participant not removed: ${JSON.stringify(body.data)}`).toBeTruthy();
        await expect(this.participantRow(person.name)).toHaveCount(0);
        await this.refresh();
    }

    async changeRole(person, role) {
        this.assertSafe();
        const row = this.participantRow(person.name);
        await row.locator('button.role-select__trigger').click();
        const [response] = await Promise.all([
            this.page.waitForResponse(r => r.request().method() === 'PUT' && pathOf(r).endsWith(`/api/Chat/Conversations/${this.conversation.id}/participants/${person.id}/role`)),
            row.locator('button.role-select__option').filter({ hasText: new RegExp(`^\\s*${role}\\s*$`) }).click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'role not changed').toBeTruthy();
        expect(response.request().postDataJSON()).toEqual({ role: TeamChatGroups.ROLES[role] });
        expect(body.data.participants.find(p => p.userId === person.id).role).toBe(TeamChatGroups.ROLES[role]);
        this.conversation = body.data;
        await expect(row.locator('.role-select__trigger')).toHaveText(role);
    }

    // ---- messages -----------------------------------------------------------------------------------------------

    /** Types '@' and the person's first name, picks them from the mention list and sends; returns the saved message. */
    async sendMention(text, person) {
        this.approvedPerson(person);
        this.assertSafe();
        await this.compose.fill(`${text} `);
        await this.compose.press('End');
        await this.compose.pressSequentially(`@${person.name.split(' ')[0]}`, { delay: 30 });
        await this.page.locator('.mention-menu button.mention-option').filter({ hasText: person.name }).click();
        await expect(this.compose).toHaveValue(`${text} @${person.name} `);
        const [response] = await Promise.all([
            this.page.waitForResponse(r => this.isMessagePost(r)),
            this.sendBtn.click(),
        ]);
        const body = await response.json();
        expect(response.ok() && body.succeeded, 'mention not sent').toBeTruthy();
        expect(response.request().postDataJSON().mentions).toEqual([{ type: 1, id: person.id, displayName: person.name, handle: person.name }]);
        const message = body.data;
        expect(message.body).toBe(`${text} @${person.name}`);
        expect(message.mentions.map(m => m.userId)).toEqual([person.id]);
        await expect(this.messageRow(message.id).locator('.chat-mention')).toHaveText(`@${person.name}`);
        return message;
    }

    // ---- cleanup (after a test; only conversations this run created, checked again here) ------------------------

    /**
     * group: the approved people are removed and the group is archived for the automation user (it stays an empty
     * group of the automation user, out of the inbox).
     * discussion: the automation user leaves and hides it, so the case's Team Chat tab lists only the case conversation
     * again; the last admin cannot leave, so the approved person is made Admin first (the discussion stays theirs).
     * direct: kept (the same conversation is reused every run); its test messages are deleted by the message tracker.
     */
    async cleanupConversation({ id, kind }) {
        const base = `/api/Chat/Conversations/${id}`;
        const call = async (method, path, data) => {
            const { response, body } = await this.api(method, path, data);
            if (!(response.ok() && body.succeeded)) console.warn(`Team Chat cleanup ${method} ${path}: HTTP ${response.status()} ${JSON.stringify(body.data)}`);
            return body;
        };
        const { body } = await this.api('GET', base);
        const conv = body.data;
        if (!conv || typeof conv !== 'object') return;                         // already left
        const me = conv.participants.find(p => p.userName === this.automationUser);
        if (!me || conv.createdByUserId !== me.userId) {
            console.warn(`Team Chat cleanup: conversation ${id} was not created by the automation user; left as it is`);
            return;
        }
        const approvedIds = this.approved.map(p => p.id);
        if (kind === 'group') {
            for (const p of conv.participants) if (approvedIds.includes(p.userId)) await call('DELETE', `${base}/participants/${p.userId}`);
            if (!conv.isArchived) await call('PUT', `${base}/preferences`, { isArchived: true });
        } else if (kind === 'discussion') {
            let heir = conv.participants.find(p => approvedIds.includes(p.userId));
            if (!heir) {
                await call('POST', `${base}/participants`, { userIds: [approvedIds[0]] });
                heir = { userId: approvedIds[0], role: 1 };
            }
            if (heir.role !== 3) await call('PUT', `${base}/participants/${heir.userId}/role`, { role: 3 });
            await call('DELETE', `${base}/participants/${me.userId}`);
            await call('DELETE', base);
        }
    }
}

module.exports = { TeamChatGroups };
