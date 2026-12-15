import { eq } from "drizzle-orm";
import { financeJournal, tutorEarningSources } from "../../drizzle/schema.js";
import type { MySql2Database } from "drizzle-orm/mysql2";
import { sydneyDate } from "../../shared/standardSupport.js";
import { bookJournal, type JournalEntry } from "./ledger.js";
import { tutorEarning } from "./tutorLedger.js";

type Transaction = Pick<MySql2Database, "insert" | "select">;
type TutorSource = Omit<typeof tutorEarningSources.$inferInsert, "createdAt"> & {
  basis: Parameters<typeof tutorEarning>[0]["basis"];
};

export const financeStagingOrigin = "https://schrool-platform-staging-3583c1139100.herokuapp.com";
export function financePostingEnabled() {
  return process.env.APP_BASE_URL?.trim() === financeStagingOrigin &&
    process.env.SCHROOL_STAGING_LEDGER === "1";
}

// Called inside the same DB transaction as the originating event.
export async function postJournal(tx: Transaction, entry: JournalEntry) {
  bookJournal([entry]);
  await tx.insert(financeJournal).values({ source: entry.source, entryJson: JSON.stringify(entry) })
    .onDuplicateKeyUpdate({ set: { source: entry.source } });
  const [stored] = await tx.select().from(financeJournal).where(eq(financeJournal.source, entry.source)).for("update");
  if (!stored) throw new Error("Journal entry could not be read back.");
  bookJournal([JSON.parse(stored.entryJson), entry]);
}

export async function postEnrollmentReceipt(tx: Transaction, payment: {
  enrollmentId: number; reference: string; amountCents: number; paidAt: Date;
}) {
  if (!financePostingEnabled()) return;
  await postJournal(tx, {
    source: `stripe-test-receipt:${payment.reference}`,
    effectiveDate: sydneyDate(payment.paidAt),
    evidence: `Enrolment #${payment.enrollmentId}; verified Stripe test checkout`,
    lines: [
      { account: "processor_clearing", debitCents: payment.amountCents, creditCents: 0 },
      { account: "deferred_revenue", debitCents: 0, creditCents: payment.amountCents },
    ],
  });
}

export async function captureTutorEarning(tx: Transaction, source: TutorSource) {
  if (!financePostingEnabled()) return;
  await tx.insert(tutorEarningSources).values(source)
    .onDuplicateKeyUpdate({ set: { bookingId: source.bookingId } });
  const [stored] = await tx.select().from(tutorEarningSources)
    .where(eq(tutorEarningSources.bookingId, source.bookingId)).for("update");
  if (!stored || stored.tutorId !== source.tutorId || stored.basis !== source.basis ||
      stored.effectiveDate !== source.effectiveDate || stored.evidence !== source.evidence) {
    throw new Error("Booking already recorded with different earnings evidence.");
  }
}
