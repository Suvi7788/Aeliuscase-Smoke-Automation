const { test } = require("@playwright/test");
const PDRatingSection = require("../../../../pages/case/pdRatingSection");
const settlementData = require("../../../../data/settlementData.json");
const { uniqueSettlementText, pdRatingCleanup, setupOwnMedicalProvider, settlementTracker } = require("../../../utils/settlementSetup");

// A PD rating needs a doctor: each test adds its own Medical Provider party, then its own rating (unique rating
// string), and removes both afterwards. Ratings it did not create are never touched.
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

async function createOwn(page, label) {
    const provider = await setupOwnMedicalProvider(page, label, own);
    const ratings = new PDRatingSection(page);
    const doctor = await ratings.openWithOwnDoctor(provider.id);
    const rating = {
        ratingString: uniqueSettlementText('PD', label),
        rptType: settlementData.pdRptType,
        pdRating: settlementData.pdRating,
        recommendation: settlementData.pdRecommendation,
    };
    const ref = {};
    const handle = own.onCleanup(pdRatingCleanup(rating.ratingString, ref));
    ref.id = (await ratings.createOwnPdRating(rating, doctor)).id;
    return { ratings, rating, doctor, ref, handle };
}

test.describe('Update PDRatings', () => {
    test('Update PDRatings', async ({ page }) => {
        const { ratings, rating, ref, handle } = await createOwn(page, 'Update');
        const updated = `${settlementData.recommendedFutureMedicalCareTxt} ${rating.ratingString}`;
        await ratings.updateOwnRecommendation(rating.ratingString, updated);
        // Persistence: the new recommendation is listed after a reload
        await ratings.reopen();
        await ratings.expectOwnPdRating(rating.ratingString, rating.pdRating, updated);
        await ratings.deleteOwnPdRating(rating.ratingString, ref.id);
        own.done(handle);
    });
});
