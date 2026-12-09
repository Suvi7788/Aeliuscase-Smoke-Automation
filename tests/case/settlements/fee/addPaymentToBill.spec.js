const { test } = require("@playwright/test");
const FeeSection = require("../../../../pages/case/FeeSection");
const SettlementSection = require("../../../../pages/case/SettlementSection");
const settlementData = require("../../../../data/settlementData.json");
const { uniqueSettlementText, feeCleanup, settlementTracker } = require("../../../utils/settlementSetup");

// The fee bills already on the automation case were entered by another user and are never touched. Each test adds
// its own "Other" bill (unique amount and comment), acts only on it and deletes it (payments first).
test.use({ viewport: { width: 1920, height: 1080 } });

const own = settlementTracker();

test.beforeEach(async ({ page }) => {
    await page.goto('/dashboard');
});

test.afterEach(async ({ page }) => {
    await own.cleanup(page);
});

async function createOwnBill(page, label) {
    const fees = new FeeSection(page);
    await fees.settlement.open();
    const amount = await fees.uniqueAmount();
    const comment = uniqueSettlementText('Fee', label);
    const records = [];
    const handle = own.onCleanup(feeCleanup(records));
    const bill = await fees.createOwnBill(amount, comment);
    records.push({ id: bill.id, text: SettlementSection.money(amount) });
    return { fees, bill, amount, comment, records, handle };
}

test.describe('Add Settlements', () => {
    test('Add Settlements @smoke', async ({ page }) => {
        const { fees, bill, amount, records, handle } = await createOwnBill(page, 'Payment');
        // Pay the bill in full: the payment row then carries the same unique amount
        const payment = await fees.addPaymentToOwnBill(amount, amount);
        records.unshift({ id: payment.id, text: SettlementSection.money(amount) });
        // Persistence: the bill shows the payment after a reload
        await fees.reopen();
        await fees.expectPayment(bill, payment);
        await fees.deleteOwnFee(payment.id, SettlementSection.money(amount));
        await fees.deleteOwnFee(bill.id, SettlementSection.money(amount));
        own.done(handle);
    });
});
