const { test, expect } = require('@playwright/test');
const { uniqueParty, uniquePartyComment } = require('./partySetup');

/**
 * Tracks the parties a test created and has not deleted yet; cleanup(openParties) removes the leftovers with the
 * ownership-checked delete (a failed cleanup is reported, not thrown: the test has already failed with its own error).
 */
const partyTracker = () => {
    let own = [];
    return {
        track: (type, comment) => own.push({ type, comment }),
        retrack: (comment, updated) => own.filter(p => p.comment === comment).forEach(p => { p.comment = updated; }),
        untrack: (comment) => { own = own.filter(p => p.comment !== comment); },
        async cleanup(page, openParties) {
            const leftovers = own;
            own = [];
            if (!leftovers.length) return;
            await page.goto('/dashboard');
            const { partiesSection } = await openParties(page);
            for (const party of leftovers) {
                await partiesSection.deleteOwnParty(party.type, party.comment)
                    .catch(e => console.warn(`Cleanup: could not delete own party '${party.comment}': ${e.message.split('\n')[0]}`));
            }
        },
    };
};

/**
 * One test-owned party of the given type through create -> view (persisted after a reload) -> update -> delete
 * (gone after a reload), on the case whose Parties tab is open. Every new case party is also copied into the firm
 * Rolodex (no delete there), so one party covers all four actions.
 */
// partyOption: 'Party Options' value where the case type requires it (Personal Injury, Civil, Employment Law)
async function ownPartyLifecycle(page, { partiesSection, partyForm, caseTabs }, type, tracker, { partyOption } = {}) {
    const own = { ...uniqueParty(type), partyOption };
    const updated = uniquePartyComment(`Updated ${type}`);
    let party;

    await test.step(`Create ${type} Party`, async () => {
        tracker.track(type, own.comment);         // tracked before saving: a failure after the save is cleaned up too
        party = await partiesSection.createOwnParty(type, own);
    });

    await test.step(`View ${type} Party (persisted after reload)`, async () => {
        await partiesSection.expectOwnPartyPersisted(type, own.comment, caseTabs,
            { id: party.id, partyTypeName: type, company: own.company, comments: own.comment });
    });

    await test.step(`Update ${type} Party`, async () => {
        await partiesSection.openOwnParty(type, own.comment);
        await partyForm.navigateToEditParty();
        await partyForm.updatePartyForm(updated);
        const saved = page.waitForResponse(r => r.request().method() === 'PUT' && /\/api\/CaseParties(\/\d+)?$/i.test(new URL(r.url()).pathname));
        await partyForm.savePartyForm();
        const response = await saved;
        const sent = response.request().postDataJSON();
        expect(sent.id, 'the update was not sent for the test-owned party').toBe(party.id);
        const body = await response.json();
        expect(response.ok() && body.succeeded, `party update failed: HTTP ${response.status()} ${JSON.stringify(body.errors)}`).toBeTruthy();
        expect(body.data.comments).toBe(updated);
        tracker.retrack(own.comment, updated);
        await partiesSection.verifyPartyUpdate();
        await partiesSection.closeSidePanel();
        await partiesSection.expectOwnPartyPersisted(type, updated, caseTabs, { id: party.id, company: own.company, comments: updated });
    });

    await test.step(`Delete ${type} Party`, async () => {
        const id = await partiesSection.deleteOwnParty(type, updated);
        tracker.untrack(updated);
        expect(id).toBe(party.id);
        await partiesSection.expectOwnPartyGone(type, id, caseTabs);
    });
}

module.exports = { partyTracker, ownPartyLifecycle };
