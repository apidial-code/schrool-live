import assert from "node:assert/strict";
import { randomUUID, randomInt } from "node:crypto";
import { eq } from "drizzle-orm";
import { financeJournal, tutorEarningSources } from "../../drizzle/schema.js";
import { getDb } from "../db.js";
import { captureTutorEarning, financePostingEnabled, postEnrollmentReceipt, postJournal } from "../finance/posting.js";
import { financeReport } from "../finance/report.js";
import type { JournalEntry } from "../finance/ledger.js";

async function verify() {
  if (!financePostingEnabled() || !process.env.DATABASE_URL || process.env.DATABASE_URL !== process.env.JAWSDB_URL) {
    throw new Error("Use the Schrool staging database with the staging ledger enabled.");
  }
  const db = await getDb();
  const reference = `verification-${randomUUID()}`;
  const receiptKey = `stripe-test-receipt:${reference}`;
  const gstKey = `verification-gst:${reference}`;
  // Negative synthetic identifiers are outside the app's auto-increment ID range.
  const bookingId = -randomInt(1, 2147483647);
  const effectiveDate = "2026-12-21";
  const receipt = { enrollmentId: 0, reference, amountCents: 12000, paidAt: new Date("2026-12-21T01:00:00Z") };
  const earningSource = { bookingId, tutorId: 0, basis: "delivery" as const, effectiveDate, evidence: "Synthetic verification fixture" };
  const gstEntry: JournalEntry = {
    source: gstKey, effectiveDate, evidence: "Synthetic GST classification fixture",
    lines: [
      { account: "receivables", debitCents: 11000, creditCents: 0 },
      { account: "sales", debitCents: 0, creditCents: 10000 },
      { account: "gst_collected", debitCents: 0, creditCents: 1000 },
      { account: "operating_expense", debitCents: 4000, creditCents: 0 },
      { account: "gst_credits", debitCents: 400, creditCents: 0 },
      { account: "supplier_payable", debitCents: 0, creditCents: 4400 },
    ],
  };
  const rollback = new Error("Rollback successful verification fixture");
  await assert.rejects(db.transaction(async (tx: any) => {
    await postEnrollmentReceipt(tx, receipt);
    await postEnrollmentReceipt(tx, receipt);
    await assert.rejects(postEnrollmentReceipt(tx, { ...receipt, amountCents: 14000 }), /different details/);
    await captureTutorEarning(tx, earningSource);
    await captureTutorEarning(tx, earningSource);
    await assert.rejects(captureTutorEarning(tx, { ...earningSource, tutorId: 1 }), /different earnings evidence/);
    await postJournal(tx, gstEntry);
    await postJournal(tx, gstEntry);
    const receipts = await tx.select().from(financeJournal).where(eq(financeJournal.source, receiptKey));
    const coded = await tx.select().from(financeJournal).where(eq(financeJournal.source, gstKey));
    const earnings = await tx.select().from(tutorEarningSources).where(eq(tutorEarningSources.bookingId, bookingId));
    assert.equal(receipts.length, 1);
    assert.equal(coded.length, 1);
    assert.equal(earnings.length, 1);
    const summary = financeReport([JSON.parse(receipts[0].entryJson), JSON.parse(coded[0].entryJson)], effectiveDate, effectiveDate);
    assert.deepEqual(summary.bas, {
      gstSalesCents: "1000", gstPurchasesCents: "400", netGstCents: "600", unclassifiedReceiptCount: 1,
    });
    throw rollback;
  }), error => error === rollback);
  assert.equal((await db.select().from(financeJournal).where(eq(financeJournal.source, receiptKey))).length, 0);
  assert.equal((await db.select().from(financeJournal).where(eq(financeJournal.source, gstKey))).length, 0);
  assert.equal((await db.select().from(tutorEarningSources).where(eq(tutorEarningSources.bookingId, bookingId))).length, 0);
  console.log("PASS: staging MySQL deduplication and draft GST totals. All test entries rolled back.");
}

verify().then(() => process.exit(0)).catch(error => {
  console.error(error);
  process.exit(1);
});
