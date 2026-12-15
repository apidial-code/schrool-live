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

const { financeStagingOrigin, postEnrollmentReceipt, captureTutorEarning } = await import("../finance/posting.js");
const { getTableName } = await import("drizzle-orm");
const rows = new Map<string, Record<string, unknown>>();
function key(table: Parameters<typeof getTableName>[0], value: Record<string, unknown>) {
  return getTableName(table) + ":" + String(value.source ?? value.bookingId);
}
let last = "";
const tx = {
  insert(table: Parameters<typeof getTableName>[0]) {
    return { values(value: Record<string, unknown>) {
      return { async onDuplicateKeyUpdate() {
        last = key(table, value);
        if (!rows.has(last)) rows.set(last, value);
      } };
    } };
  },
  select() {
    return { from() { return { where() { return { async for() { return [rows.get(last)]; } }; } }; } };
  },
} as unknown as Parameters<typeof postEnrollmentReceipt>[0];

const receiptSource = { enrollmentId: 30, reference: "pi_test_duplicate", amountCents: 12000, paidAt: new Date("2026-12-20T15:00:00Z") };
process.env.APP_BASE_URL = financeStagingOrigin;
delete process.env.SCHROOL_STAGING_LEDGER;
await postEnrollmentReceipt(tx, receiptSource);
assert.equal(rows.size, 0);
process.env.SCHROOL_STAGING_LEDGER = "1";
await postEnrollmentReceipt(tx, receiptSource);
await postEnrollmentReceipt(tx, receiptSource);
assert.equal(rows.size, 1);
await assert.rejects(postEnrollmentReceipt(tx, { ...receiptSource, amountCents: 14000 }), /different details/);
const source = { bookingId: 5, tutorId: 1, basis: "delivery" as const, effectiveDate, evidence: "Teaching report #1" };
await captureTutorEarning(tx, source);
await captureTutorEarning(tx, source);
assert.equal(rows.size, 2);
await assert.rejects(captureTutorEarning(tx, { ...source, tutorId: 2 }), /different earnings evidence/);
assert.equal(rows.size, 2);
console.log("PASS: posting adapters ignore duplicate receipts and bookings, reject conflicting retries, and require staging opt-in.");

const { financeReport } = await import("../finance/report.js");
const gstCredit: JournalEntry = {
  source: "expense:test-1", effectiveDate, evidence: "Test tax invoice",
  lines: [
    { account: "operating_expense", debitCents: 4000, creditCents: 0 },
    { account: "gst_credits", debitCents: 400, creditCents: 0 },
    { account: "supplier_payable", debitCents: 0, creditCents: 4400 },
  ],
};
const uncoded = JSON.parse(rows.get("finance_journal:stripe-test-receipt:pi_test_duplicate")!.entryJson as string);
assert.deepEqual(financeReport([receipt, gstCredit, gstCredit, uncoded], effectiveDate, effectiveDate).bas, {
  gstSalesCents: "2000", gstPurchasesCents: "400", netGstCents: "1600", unclassifiedReceiptCount: 1,
});
assert.equal(financeReport([receipt, gstCredit], "2026-12-22", "2026-12-23").bas.netGstCents, "0");
const { financeRouter } = await import("../routers/finance.js");
const caller = (role: string, accountStatus = "active") => financeRouter.createCaller({
  user: { id: 1, name: null, email: null, role, accountStatus },
  req: {} as any,
  res: { setHeader() {} } as any,
  sessionTokenHash: null,
});
const period = { start: effectiveDate, end: effectiveDate };
await assert.rejects(caller("admin").report(period), { code: "FORBIDDEN" });
await assert.rejects(caller("super_admin", "pending").report(period), { code: "FORBIDDEN" });
delete process.env.SCHROOL_STAGING_LEDGER;
await assert.rejects(caller("super_admin").report(period), { code: "PRECONDITION_FAILED" });
console.log("PASS: draft BAS GST period, duplicate exclusion, unclassified receipts and report access guards.");
