import assert from "node:assert/strict";
import { bookJournal, ledgerBalances, type JournalEntry } from "../finance/ledger.js";
import { tutorEarning, tutorSettlement } from "../finance/tutorLedger.js";

const effectiveDate = "2026-12-21";
const base = { tutorId: 1, cents: 8000, effectiveDate, evidence: "Test teaching record" };
const delivery = tutorEarning({ ...base, bookingId: 1, basis: "delivery" });
const absence = tutorEarning({ ...base, bookingId: 2, basis: "paid_absence" });
const replacement = tutorEarning({ ...base, bookingId: 3, basis: "replacement" });
const cover = tutorEarning({ ...base, tutorId: 2, bookingId: 4, basis: "cover" });
assert.throws(() => bookJournal([cover, tutorEarning({ ...base, bookingId: 4, basis: "delivery" })]),
  /already posted/);

const payment = { ...base, cents: 24000, effectiveDate: "2026-12-24", providerReference: "batch-37" };
assert.equal(tutorSettlement({ ...payment, status: "released" }), null);
assert.equal(tutorSettlement({ ...payment, status: "failed" }), null);
const settled = tutorSettlement({ ...payment, status: "settled" })!;

const receipt: JournalEntry = {
  source: "payment:test-1", effectiveDate, evidence: "Test processor receipt",
  lines: [
    { account: "processor_clearing", debitCents: 22000, creditCents: 0 },
    { account: "sales", debitCents: 0, creditCents: 20000 },
    { account: "gst_collected", debitCents: 0, creditCents: 2000 },
  ],
};
const entries = [receipt, delivery, absence, replacement, cover, settled, settled];
assert.throws(() => bookJournal([{ ...receipt, lines: receipt.lines.slice(0, 2) }]), /must balance/);
assert.equal(bookJournal(entries).length, 6);
assert.equal(ledgerBalances(entries, effectiveDate).tutorOutstanding.get(1), 24000n);
const final = ledgerBalances(entries, "2026-12-24");
assert.equal(final.tutorOutstanding.get(1), 0n);
assert.equal(final.tutorOutstanding.get(2), 8000n);
assert.equal(final.accounts.get("tutor_expense"), 32000n);
assert.equal(final.accounts.get("bank"), -24000n);
assert.equal(final.accounts.get("gst_collected"), -2000n);
console.log("PASS: balanced journals, gross receipt and GST, tutor delivery, absence, replacement and cover.");
console.log("PASS: settlement clears payable without repeating expenses, retries do not double post.");

const { taxEstimate } = await import("../finance/taxEstimate.js");
const estimate = taxEstimate(entries, {
  startsOn: "2026-07-01", endsOn: "2027-06-30", companyRateBasisPoints: 2500, approvedBy: "Synthetic test settings",
}, [{ cents: 20000n, reference: "Test tax adjustment" }]);
assert.equal(estimate.accountingProfitCents, -12000n);
assert.equal(estimate.adjustedProfitCents, 8000n);
assert.equal(estimate.estimatedCompanyTaxCents, 2000n);
console.log("PASS: tax estimate uses configured rate and referenced adjustments, excluding GST and settlement.");
