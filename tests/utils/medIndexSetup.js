const { Menu } = require('../../pages/Menu');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { PartiesSection } = require('../../pages/case/PartiesSection');
const MedIndexSection = require('../../pages/case/MedIndexSection');
const caseData = require('../../data/caseData.json');
const partyData = require('../../data/partyData.json');
const medIndexData = require('../../data/medIndexData.json');
const { uniqueParty } = require('./partySetup');

// The requestor field accepts letters and spaces only, so the timestamp is spelled with letters (0->a ... 9->j).
const uniqueRequestor = (label) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').replace(/\d/g, d => 'abcdefghij'[d]);
    return `${medIndexData.requestorPrefix} ${label} ${stamp}`;
};

/**
 * An exam needs a Medical Provider on the case. Each test adds its own provider party (unique comment and company),
 * then opens Med Index. Returns the page objects and the saved provider (its unique company selects it in the exam).
 * Defaults: the WCAB automation case. Other case types pass their case, primary party ('Plaintiff') and the
 * 'Party Options' value their new parties require.
 */
const setupOwnProvider = async (page, label, own, { caseNo = caseData.caseNo, primaryParty, partyOption } = {}) => {
    const parties = new PartiesSection(page, { primaryParty });
    await new Menu(page).searchForCase(caseNo);
    const caseTabs = new CaseTabs(page);
    await parties.openTab(caseTabs);
    const values = { ...uniqueParty(`MedIndex ${label}`), partyOption };
    own.trackParty(values.comment);
    const provider = await parties.createOwnParty(partyData.medicalProvider, values);
    await caseTabs.open('medIndex');
    const medIndex = new MedIndexSection(page);
    await medIndex.waitForTab();
    return { medIndex, caseTabs, provider };
};

/** Tracks own exams (by requestor) and provider parties (by comment); cleanup() removes whatever is left. */
const medIndexTracker = ({ caseNo = caseData.caseNo, primaryParty } = {}) => {
    const exams = new Set();
    const parties = new Set();
    return {
        trackExam: (r) => exams.add(r),
        untrackExam: (r) => exams.delete(r),
        trackParty: (c) => parties.add(c),
        async cleanup(page) {
            if (!exams.size && !parties.size) return;
            try {
                await page.goto('/dashboard');
                await new Menu(page).searchForCase(caseNo);
                const caseTabs = new CaseTabs(page);
                if (exams.size) {
                    await caseTabs.open('medIndex');
                    const medIndex = new MedIndexSection(page);
                    await medIndex.waitForTab();
                    for (const r of exams) if (await medIndex.row(r).count() === 1) await medIndex.deleteOwnExam(r);
                }
                const partiesSection = new PartiesSection(page, { primaryParty });
                await partiesSection.openTab(caseTabs);
                for (const c of parties) await partiesSection.deleteOwnParty(partyData.medicalProvider, c);
            } catch (e) {
                console.warn(`Med Index cleanup failed, check case ${caseNo} for exams [${[...exams].join(' | ')}] and Medical Provider parties [${[...parties].join(' | ')}]\n${e.message}`);
            }
            exams.clear();
            parties.clear();
        },
    };
};

module.exports = { uniqueRequestor, setupOwnProvider, medIndexTracker };
