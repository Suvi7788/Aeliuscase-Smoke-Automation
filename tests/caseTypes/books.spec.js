const { test, expect } = require('@playwright/test');
const { caseTypeProfiles } = require('../../config/caseTypeProfiles');
const { CaseTabs } = require('../../pages/case/CaseTabs');
const { BooksSection } = require('../../pages/case/BooksSection');
const data = require('../../data/booksData.json');
const { ownRecordTracker } = require('../utils/ownRecords');
const { uniqueText, openDedicatedCase } = require('../utils/caseTypeSetup');

// Payment # accepts digits only; receipts and checks show no memo in their rows, so the number identifies them
const uniquePaymentNo = () => `9${String(Date.now()).slice(-7)}`;

/**
 * Case > Books smoke on the dedicated automation case of every case type (WCAB, Personal Injury, Civil, Employment
 * Law): the same screen on all four (verified in UAT, 2026-12-11), defined once and registered per case type profile.
 * Titles start with '[<tag>]'.
 *
 * Data: each test creates its own uniquely labelled records and removes them (through the UI where the test checks the
 * delete; otherwise, and after a failure, through the app's own delete endpoint for exactly the ids the test saved).
 * Check requests have no delete in the UI and are always removed that way.
 */
function defineBooks(profile) {
    const T = (title) => `[${profile.tag}] ${title}`;
    const memo = (label) => uniqueText(data.memoPrefix, profile, label);

    const owned = {
        receipts: ownRecordTracker({ kind: 'Books receipt', createApi: /\/api\/CaseBooks\/AddNewReceivedPayment$/, marker: data.memoPrefix,
            deletePath: (id) => `/api/CaseBooks/DeleteReceivedPayment/${id}`, deleteParams: {} }),
        checks: ownRecordTracker({ kind: 'Books outgoing check', createApi: /\/api\/CaseBooks\/AddNewClientCostPaid$/, marker: data.memoPrefix,
            deletePath: (id) => `/api/CaseBooks/DeleteClientCostPaid/${id}`, deleteParams: {} }),
        deductions: ownRecordTracker({ kind: 'Books deduction/cost', createApi: /\/api\/Settlements\/AddNewSettlementsDeductionCost$/, marker: data.memoPrefix,
            deletePath: (id) => `/api/Settlements/DeleteSettlementsDeductionCost/${id}`, deleteParams: { isDeletedFromBooks: 'true' } }),
        checkRequests: ownRecordTracker({ kind: 'Books check request', createApi: /\/api\/CaseBooks\/AddNewCheckRequest$/, marker: data.memoPrefix,
            deletePath: (id) => `/api/CaseBooks/DeleteCheckRequest/${id}`, deleteParams: {} }),
    };

    const openBooks = async (page) => {
        const caseTabs = new CaseTabs(page);
        const books = new BooksSection(page);
        await openDedicatedCase(page, profile);
        await books.open(caseTabs);
        return { books, caseTabs };
    };

    test.describe(T(`${profile.label} Books`), () => {
        // the Books tables are wider than 1280px
        test.use({ viewport: { width: 1920, height: 1080 } });

        test.beforeEach(async ({ page }) => {
            for (const tracker of Object.values(owned)) tracker.attach(page);
        });

        test.afterEach(async ({ page }) => {
            for (const tracker of Object.values(owned)) await tracker.cleanup(page);
        });

        test(T('Books tab loads all ledger sections @smoke'), async ({ page }) => {
            const { books } = await openBooks(page);
            await books.expectLoaded();
        });

        test(T('Books required fields: receipt and check request are not saved incomplete @smoke'), async ({ page }) => {
            const { books, caseTabs } = await openBooks(page);
            const before = { receipts: books.lists.receipts.length, checkRequests: books.lists.checkRequests.length };
            const creates = books.watchCreates();
            try {
                await books.expectReceiptRequiredFields();
                await books.expectCheckRequestNeedsPayee(data.checkRequestAmount);
            } finally {
                creates.stop();
            }
            expect(creates.sent, 'an incomplete Books form was saved').toEqual([]);
            await books.reopen(caseTabs);
            expect(books.lists.receipts.length).toBe(before.receipts);
            expect(books.lists.checkRequests.length).toBe(before.checkRequests);
        });

        test(T('Books receipt: add, view, edit and delete @smoke'), async ({ page }) => {
            test.setTimeout(180000);
            const { books, caseTabs } = await openBooks(page);
            const values = { category: data.category, amount: data.receiptAmount, memo: memo('Receipt') };
            const receipt = await books.addReceipt(values);
            await books.reopen(caseTabs);
            await books.expectReceipt(receipt, values);
            await books.viewReceipt(receipt, values.memo);
            await books.editReceiptAmount(receipt, data.updatedReceiptAmount);
            await books.reopen(caseTabs);
            await books.expectReceipt(receipt, { ...values, amount: data.updatedReceiptAmount });
            await books.deleteReceipt(receipt);
            owned.receipts.untrack(receipt.id);
            await books.reopen(caseTabs);
            expect(books.lists.receipts.map(r => r.id)).not.toContain(receipt.id);
            await expect(books.receiptRow(receipt.paymentId)).toHaveCount(0);
        });

        test(T('Books outgoing check: add updates the losses summary, delete restores it @smoke'), async ({ page }) => {
            test.setTimeout(180000);
            const { books, caseTabs } = await openBooks(page);
            const miscBefore = await books.summaryLoss('Misc Costs');
            const values = { paymentNo: uniquePaymentNo(), category: data.category, amount: data.checkAmount, memo: memo('Check') };
            const check = await books.addOutgoingCheck(values);
            await books.reopen(caseTabs);
            await books.expectOutgoingCheck(check, values);
            // the client cost paid counts as a Misc Cost loss
            expect(await books.summaryLoss('Misc Costs')).toBeCloseTo(miscBefore + Number(data.checkAmount), 2);
            await books.deleteOutgoingCheck(check);
            owned.checks.untrack(check.id);
            await books.reopen(caseTabs);
            expect(books.lists.checks.map(r => r.id)).not.toContain(check.id);
            expect(await books.summaryLoss('Misc Costs')).toBeCloseTo(miscBefore, 2);
        });

        test(T('Books deduction and cost: add, edit and delete @smoke'), async ({ page }) => {
            test.setTimeout(180000);
            const { books, caseTabs } = await openBooks(page);
            const deductionsBefore = await books.summaryLoss('Deductions');
            const deduction = { amount: data.deductionAmount, description: memo('Deduction') };
            const cost = { amount: data.costAmount, description: memo('Cost') };
            const ownDeduction = await books.addDeductionCost('Deduction', deduction);
            const ownCost = await books.addDeductionCost('Cost', cost);
            await books.reopen(caseTabs);
            await books.expectDeductionCost(ownDeduction, 'Deduction', deduction);
            await books.expectDeductionCost(ownCost, 'Cost', cost);
            // the deduction counts in the summary's Deductions loss
            expect(await books.summaryLoss('Deductions')).toBeCloseTo(deductionsBefore + Number(data.deductionAmount), 2);
            const updated = memo('Deduction Edited');
            await books.editDeductionCostDescription(ownDeduction, 'Deduction', deduction.description, updated);
            await books.reopen(caseTabs);
            await books.expectDeductionCost(ownDeduction, 'Deduction', { ...deduction, description: updated });
            await books.deleteDeductionCost(ownDeduction, updated);
            owned.deductions.untrack(ownDeduction.id);
            await books.deleteDeductionCost(ownCost, cost.description);
            owned.deductions.untrack(ownCost.id);
            await books.reopen(caseTabs);
            expect(books.lists.deductions.map(r => r.id)).not.toContain(ownDeduction.id);
            expect(books.lists.deductions.map(r => r.id)).not.toContain(ownCost.id);
            expect(await books.summaryLoss('Deductions')).toBeCloseTo(deductionsBefore, 2);
        });

        test(T('Books check request: request a common check payable to the client @smoke'), async ({ page }) => {
            const { books, caseTabs } = await openBooks(page);
            const values = { payableParty: profile.primaryParty, amount: data.checkRequestAmount, description: memo('Check Request') };
            const request = await books.addCheckRequest(values);
            await books.reopen(caseTabs);
            await books.expectCheckRequest(request, values);
            // no delete in the UI: the tracker removes the request through the app's own endpoint after the test
        });
    });
}

for (const profile of Object.values(caseTypeProfiles)) defineBooks(profile);
