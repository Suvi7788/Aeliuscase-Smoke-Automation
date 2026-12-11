const fs = require('fs');
const path = require('path');
const { Menu } = require('../../pages/Menu');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { CaseDocsSection } = require('../../pages/case/CaseDocsSection');
const caseData = require('../../data/caseData.json');
const documentData = require('../../data/documentData.json');

/**
 * Copies the case document fixture to a uniquely named file in the test's output folder.
 * The app ignores an upload whose name already exists on the case, and the unique name is
 * also how the tests recognise the document as their own.
 */
const FIXTURE_EXT = path.extname(documentData.caseDocFixture);

/** Unique tag for one test; every document the test uploads or creates carries it in its name. */
const uniqueCaseDocTag = (label) => {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '');   // e.g. 20261209064327123
    return `${path.basename(documentData.caseDocFixture, FIXTURE_EXT)}-${label}-${stamp}`;
};

/** Copies the fixture to `<name>.pdf` in the test's output folder. */
const caseDocFile = (testInfo, name) => {
    const file = testInfo.outputPath(`${name}${FIXTURE_EXT}`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(documentData.caseDocFixture, file);
    return { file, name };
};

/** One uniquely named copy of the fixture; its name is also the test's search tag. */
const uniqueCaseDocFile = (testInfo, label) => caseDocFile(testInfo, uniqueCaseDocTag(label));

/** Opens the smoke case (or the given case) on its Docs tab. */
const openCaseDocs = async (page, caseNo = caseData.caseNo) => {
    const menu = new Menu(page);
    const caseTabs = new CaseTabs(page);
    await menu.searchForCase(caseNo);
    await caseTabs.open('documents');
    const docs = new CaseDocsSection(page);
    await docs.waitForList();
    return { docs, caseTabs };
};

/**
 * Tracks the file names of documents a test uploads or creates. cleanup() deletes any still on the case
 * (a test that failed part-way), matching only those exact names uploaded by the automation user.
 */
const caseDocTracker = (caseNo = caseData.caseNo) => {
    const own = new Set();
    return {
        track: (name) => own.add(name),
        untrack: (name) => own.delete(name),
        async cleanup(page) {
            if (!own.size) return;
            try {
                await page.goto('/dashboard');
                const { docs } = await openCaseDocs(page, caseNo);
                for (const name of own) {
                    await docs.search(name);
                    for (const docId of await docs.ownDocIds(name)) await docs.deleteOwn(docId, name);
                }
            } catch (e) {
                console.warn(`Case document cleanup failed, check case ${caseNo} for: ${[...own].join(' | ')}\n${e.message}`);
            }
            own.clear();
        },
    };
};

module.exports = { uniqueCaseDocTag, caseDocFile, uniqueCaseDocFile, openCaseDocs, caseDocTracker };
