const { CaseTabs } = require('../../pages/case/CaseTabs');
const { PartiesSection } = require('../../pages/case/PartiesSection');
const { PartyForm } = require('../../pages/components/PartyForm');
const SettlementSection = require('../../pages/case/SettlementSection');
const { Menu } = require('../../pages/Menu');
const settlementData = require('../../data/settlementData.json');
const partyData = require('../../data/partyData.json');
const { uniqueParty } = require('./partySetup');

// Clearly identifiable, unique text for settlement sub-records (deduction / PD rating / cost / bill descriptions)
const uniqueSettlementText = (kind, label) => `Test Automation ${kind} ${label} ${Date.now()}`;

/** Leftover removal of an own deduction (ref.id is set once it was saved). */
const deductionCleanup = (description, ref) => async (page) => {
    if (!ref.id) return;
    const DeductionSection = require('../../pages/case/DeductionSection');
    const deductions = new DeductionSection(page);
    await page.goto('/dashboard');
    await deductions.settlement.open();
    await deductions.open();
    if (await deductions.row(description).count() === 1) await deductions.deleteOwnDeduction(description, ref.id);
};

async function openParties(page) {
    const parties = new PartiesSection(page);          // created first: it keeps the party list the case loads
    await new Menu(page).searchForCase(settlementData.caseNo);
    await parties.openTab(new CaseTabs(page));
    return parties;
}

/**
 * A settlement needs a Defense Negotiator, i.e. a Defense Attorney / Insurance Carrier party on the case (the automation
 * case has none). Each test adds its own Defense Attorney party (unique comment) and returns it ({ id, company }).
 */
async function setupOwnDefenseParty(page, label, own) {
    const parties = await openParties(page);
    const values = uniqueParty(`Settlement ${label}`);
    own.trackParty(partyData.defenseAttorney, values.comment);
    const party = await parties.createOwnParty(partyData.defenseAttorney, values);
    return { id: party.id, company: party.company, comment: values.comment };
}

/**
 * Medical Summary lists the medical bills of the injury (the automation case has none): the test adds its own
 * Medical Provider party with one bill (all injuries) and returns { company, billed }.
 */
async function setupOwnMedicalBill(page, label, own) {
    const parties = await openParties(page);
    const values = uniqueParty(`Medical Summary ${label}`);
    const comment = values.comment;
    own.trackParty(partyData.medicalProvider, comment, { hasBill: true });
    const party = await parties.createOwnParty(partyData.medicalProvider, values);
    const partyForm = new PartyForm(page);
    await parties.openOwnParty(partyData.medicalProvider, comment);
    await partyForm.addMedicalBilling();
    await partyForm.fillMedicalBillingForm(settlementData.medicalBill);
    await partyForm.saveMedicalBillingForm();
    await partyForm.expectMedicalBillCount(1);
    await parties.closeSidePanel();
    return { company: party.company, billed: settlementData.medicalBill };
}

/** PD ratings need a doctor: the test adds its own Medical Provider party with its own unique doctor. */
async function setupOwnMedicalProvider(page, label, own) {
    const parties = await openParties(page);
    const values = uniqueParty(`PD Rating ${label}`);
    own.trackParty(partyData.medicalProvider, values.comment);
    const party = await parties.createOwnParty(partyData.medicalProvider, values);
    return { id: party.id, company: party.company, doctor: values.doctor };
}

/** Leftover removal of an own PD rating (ref.id is set once it was saved). */
const pdRatingCleanup = (ratingString, ref) => async (page) => {
    if (!ref.id) return;
    const PDRatingSection = require('../../pages/case/pdRatingSection');
    const ratings = new PDRatingSection(page);
    await page.goto('/dashboard');
    await ratings.settlement.open();
    await ratings.open();
    if (await ratings.row(ratingString).count() === 1) await ratings.deleteOwnPdRating(ratingString, ref.id);
};

/** Leftover removal of own fee records: ids in deletion order (payments before their bill), each with its row text. */
const feeCleanup = (records) => async (page) => {
    if (!records.length) return;
    const FeeSection = require('../../pages/case/FeeSection');
    const fees = new FeeSection(page);
    await page.goto('/dashboard');
    await fees.settlement.open();
    for (const { id, text } of records) {
        if (await page.getByRole('row').filter({ hasText: text }).count() > 0) await fees.deleteOwnFee(id, text);
    }
};

/** Leftover removal of an own negotiation (ref.id is set once it was saved). */
const negotiationCleanup = (description, ref) => async (page) => {
    if (!ref.id) return;
    const NegotiationSection = require('../../pages/case/NegotiationSection');
    const negotiations = new NegotiationSection(page);
    await page.goto('/dashboard');
    await negotiations.settlement.open();
    await negotiations.open();
    if (await negotiations.row(description).count() === 1) await negotiations.deleteOwnNegotiation(description, ref.id);
};

/**
 * Tracks own settlements (by id) and parties (by type + comment); cleanup() removes whatever is left:
 * settlements first, then the parties' medical bills, then the parties.
 * Defaults: the WCAB automation case and its injury's panel. Other case types pass their case and their settlement
 * page object (createSection(page) -> e.g. CaseTypeSettlementSection; they add no parties for a settlement).
 */
function settlementTracker({ caseNo = settlementData.caseNo, createSection = (page) => new SettlementSection(page) } = {}) {
    const settlements = new Map();
    const parties = new Map();
    const extra = new Set();
    return {
        // Leftover removal for a sub-record (deduction, PD rating, ...): fn(page) runs at cleanup unless done(handle)
        onCleanup: (fn) => { extra.add(fn); return fn; },
        done: (handle) => extra.delete(handle),
        trackParty: (type, comment, { hasBill = false } = {}) => parties.set(comment, { type, hasBill }),
        trackSettlement: (s) => settlements.set(s.id, s),
        untrackSettlement: (s) => settlements.delete(s.id),
        async cleanup(page) {
            for (const fn of extra) {
                try { await fn(page); } catch (e) { console.warn(`Settlement sub-record cleanup failed: ${e.message.split('\n')[0]}`); }
            }
            extra.clear();
            if (!settlements.size && !parties.size) return;
            try {
                await page.goto('/dashboard');
                if (settlements.size) {
                    const section = createSection(page);
                    await section.open(caseNo);
                    for (const s of settlements.values()) {
                        if (section.settlements.some(x => x.id === s.id)) await section.deleteOwnSettlement(s);
                    }
                    await page.goto('/dashboard');
                }
                if (parties.size) {
                    const partiesSection = await openParties(page);
                    const partyForm = new PartyForm(page);
                    for (const [comment, { type, hasBill }] of parties) {
                        if (hasBill) {
                            await partiesSection.openOwnParty(type, comment);
                            if (await page.getByText('Medical Billing (0)').count() === 0) await partyForm.deleteMedicalBill();
                            await partyForm.expectMedicalBillCount(0);
                            await partiesSection.closeSidePanel();
                        }
                        await partiesSection.deleteOwnParty(type, comment);
                    }
                }
            } catch (e) {
                console.warn(`Settlement cleanup failed, check case ${caseNo} for settlements [${[...settlements.keys()].join(', ')}] and parties [${[...parties.keys()].join(' | ')}]\n${e.message}`);
            }
            settlements.clear();
            parties.clear();
        },
    };
}

module.exports = { uniqueSettlementText, deductionCleanup, pdRatingCleanup, feeCleanup, negotiationCleanup, setupOwnDefenseParty, setupOwnMedicalBill, setupOwnMedicalProvider, settlementTracker };
