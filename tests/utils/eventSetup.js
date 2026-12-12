const { ownRecordTracker } = require('./ownRecords');
const eventData = require('../../data/eventData.json');

// Clearly identifiable, unique subject and description. Event subject rules (UAT): max 80 characters,
// no '[', ']' or '_' (Save silently does nothing otherwise).
const uniqueEvent = (label) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261209064327123
    const tag = `- ${label} - ${stamp}`;
    return { subject: `${eventData.Subject} ${tag}`, description: `${eventData.Description} ${tag}` };
};

/**
 * Test-owned setup: creates a uniquely labelled event (assigned only to the logged-in automation account) with the
 * page's own create method, and checks it is listed by its description (shown by every event list, unlike the
 * subject). Edit tests then act only on this event.
 */
async function createOwnEvent(createEvent, label, list) {
    const event = uniqueEvent(label);
    await createEvent(event);
    await list.expectListed(event.description);
    return event;
}

// Removes, after each test, exactly the events that test saved (ids from its own create responses)
const eventTracker = () => ownRecordTracker({
    kind: 'Event', createApi: /\/api\/CaseEvent\/?$/i, marker: `${eventData.Subject} - `,
    deletePath: (id) => `/api/CaseEvent/${id}`,
});

module.exports = { eventTracker, uniqueEvent, createOwnEvent };
