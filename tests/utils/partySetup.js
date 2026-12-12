const partyData = require('../../data/partyData.json');

const stamp = () => new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261209064327123

// Unique, clearly identifiable comment saved on a test-owned party (the party card shows no other unique value).
// Update/Delete/Billing tests act only on the party carrying this comment (PartiesSection.openOwnParty).
const uniquePartyComment = (label) => `${partyData.ownCommentPrefix} - ${label} - ${stamp()}`;

/**
 * Values for a new test-owned party: a unique comment (ownership), a unique automation company name and, for a
 * Medical Provider, a unique doctor. The app copies every new case party into the firm Rolodex (which has no delete),
 * so the company is typed as a clearly labelled automation name instead of picking a real company's suggestion, and is
 * unique so pickers that list parties by company/doctor (Med Index, PD rating, settlement negotiator) select exactly it.
 */
const uniqueParty = (label) => {
    const s = stamp();
    return {
        comment: `${partyData.ownCommentPrefix} - ${label} - ${s}`,
        company: `${partyData.companyName} ${s}`,
        // the Medical Provider's Doctor field accepts letters only: the stamp is spelled with letters (0->a ... 9->j)
        doctor: `${partyData.doctorName} ${s.replace(/\d/g, d => 'abcdefghij'[d])}`,
    };
};

module.exports = { uniquePartyComment, uniqueParty };
