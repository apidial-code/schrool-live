import type { JournalEntry } from "./ledger.js";

type TutorEvent = {
  tutorId: number;
  cents: number;
  effectiveDate: string;
  evidence: string;
};

function assertTutorEvent(event: TutorEvent) {
  if (!Number.isSafeInteger(event.cents) || event.cents <= 0 ||
      !Number.isSafeInteger(event.tutorId) || event.tutorId <= 0 || !event.evidence.trim()) {
    throw new Error("A tutor, positive amount in cents and supporting evidence are required.");
  }
}

export function tutorEarning(event: TutorEvent & {
  bookingId: number;
  basis: "delivery" | "paid_absence" | "replacement" | "cover";
}): JournalEntry {
  assertTutorEvent(event);
  if (!Number.isSafeInteger(event.bookingId) || event.bookingId <= 0) throw new Error("A booking is required.");
  return {
    source: `tutor-earning:booking:${event.bookingId}`,
    effectiveDate: event.effectiveDate,
    evidence: `${event.basis}: ${event.evidence}`,
    lines: [
      { account: "tutor_expense", debitCents: event.cents, creditCents: 0 },
      { account: "tutor_payable", debitCents: 0, creditCents: event.cents, tutorId: event.tutorId },
    ],
  };
}

export function tutorSettlement(event: TutorEvent & {
  providerReference: string;
  status: "released" | "failed" | "settled";
}): JournalEntry | null {
  if (event.status !== "settled") return null;
  assertTutorEvent(event);
  const reference = event.providerReference.trim();
  if (!reference) throw new Error("Confirmed settlement requires a provider reference.");
  return {
    source: `tutor-settlement:${reference}:${event.tutorId}`,
    effectiveDate: event.effectiveDate,
    evidence: event.evidence,
    lines: [
      { account: "tutor_payable", debitCents: event.cents, creditCents: 0, tutorId: event.tutorId },
      { account: "bank", debitCents: 0, creditCents: event.cents },
    ],
  };
}
