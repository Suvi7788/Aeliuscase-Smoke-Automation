const { test } = require("@playwright/test");
const { FirmDashboardPage } = require("../pages/FirmDashboardPage");
const { WcabCaseForm } = require("../pages/components/WcabCaseForm");
const { Menu } = require("../pages/Menu");
const { CasePage } = require("../pages/CasePage");
const newCaseData = require("../data/newCaseData.json");

// Creates one clearly labelled automation WCAB case per test (applicant 'Test Automation Case <n>'). The app offers
// no way to delete a case, so each run leaves its cases behind.
const uniqueCase = () => {
    const stamp = Date.now();
    return { firstName: newCaseData.applicantFirstName, lastName: `${newCaseData.applicantLastNamePrefix} ${stamp}`,
        employer: `${newCaseData.employerPrefix} ${stamp}` };
};

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.describe('Create Case', () => {
    test('Create WCAB Case @smoke', async ({ page }) => {
        const own = uniqueCase();
        await new FirmDashboardPage(page).openCaseForm();
        const wcabCaseForm = new WcabCaseForm(page);
        await wcabCaseForm.createCase(own.firstName, own.lastName, own.employer);
        await wcabCaseForm.verifyCaseCreation();
        await wcabCaseForm.verifyCreatedCase(own.firstName, own.lastName);
    })
})

test.describe('Create WCAB Case From Recent Case List', () => {
    test('Create WCAB Case From Recent Case List', async ({ page }) => {
        const own = uniqueCase();
        await new Menu(page).navigate("case","recentCases");
        await new CasePage(page).openCaseForm();
        const wcabCaseForm = new WcabCaseForm(page);
        await wcabCaseForm.createCase(own.firstName, own.lastName, own.employer);
        await wcabCaseForm.verifyCaseCreation();
        await wcabCaseForm.verifyCreatedCase(own.firstName, own.lastName);
    })
})
