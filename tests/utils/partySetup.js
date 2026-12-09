const partyData = require('../../data/partyData.json');

// Unique, clearly identifiable comment saved on a test-owned party (the party card shows no other unique value).
// Update/Delete/Billing tests act only on the party carrying this comment (PartiesSection.openOwnParty).
const uniquePartyComment = (label) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261209064327123
    return `${partyData.comments} - ${label} - ${stamp}`;
};

module.exports = { uniquePartyComment };
