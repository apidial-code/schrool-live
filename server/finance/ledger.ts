export type Account =
  | "bank" | "processor_clearing" | "receivables" | "deferred_revenue"
  | "sales" | "refunds" | "tutor_expense" | "tutor_payable"
  | "operating_expense" | "processor_fees" | "supplier_payable"
  | "gst_collected" | "gst_credits";

export type LedgerLine = Readonly<{
  account: Account;
  debitCents: number;
  creditCents: number;
  tutorId?: number;
}>;

export type JournalEntry = Readonly<{
  source: string;
  effectiveDate: string;
  evidence: string;
  lines: readonly LedgerLine[];
}>;

function amount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Use non-negative whole cents.");
  return BigInt(value);
}

export function bookJournal(entries: readonly JournalEntry[]) {
  const book = new Map<string, JournalEntry>();
  for (const entry of entries) {
    const date = new Date(entry.effectiveDate);
    if (!entry.source.trim() || !entry.evidence.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.effectiveDate) ||
        !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== entry.effectiveDate) {
      throw new Error("A source reference, effective date and evidence are required.");
    }
    let balance = 0n;
    for (const line of entry.lines) {
      const debit = amount(line.debitCents), credit = amount(line.creditCents);
      if ((debit === 0n) === (credit === 0n)) throw new Error("Each line must be a debit or a credit.");
      if (line.account === "tutor_payable" && (!Number.isSafeInteger(line.tutorId) || line.tutorId! <= 0)) {
        throw new Error("Tutor payable lines require a tutor.");
      }
      balance += debit - credit;
    }
    if (entry.lines.length < 2 || balance !== 0n) throw new Error("Journal entry must balance.");

    const existing = book.get(entry.source);
    if (existing) {
      const signature = (value: JournalEntry) => JSON.stringify([
        value.effectiveDate, value.evidence,
        value.lines.map(line => [line.account, line.debitCents, line.creditCents, line.tutorId]),
      ]);
      if (signature(existing) !== signature(entry)) throw new Error("Source already posted with different details.");
    } else {
      book.set(entry.source, entry);
    }
  }
  return [...book.values()];
}

export function ledgerBalances(entries: readonly JournalEntry[], throughDate: string) {
  const accounts = new Map<Account, bigint>();
  const tutorOutstanding = new Map<number, bigint>();
  for (const entry of bookJournal(entries)) {
    if (entry.effectiveDate > throughDate) continue;
    for (const line of entry.lines) {
      const net = BigInt(line.debitCents) - BigInt(line.creditCents);
      accounts.set(line.account, (accounts.get(line.account) ?? 0n) + net);
      if (line.account === "tutor_payable") {
        const tutorId = line.tutorId!;
        tutorOutstanding.set(tutorId, (tutorOutstanding.get(tutorId) ?? 0n) - net);
      }
    }
  }
  return { accounts, tutorOutstanding };
}
