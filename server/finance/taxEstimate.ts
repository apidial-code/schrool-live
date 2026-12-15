import { bookJournal, ledgerBalances, type JournalEntry } from "./ledger.js";

type TaxSettings = Readonly<{
  startsOn: string;
  endsOn: string;
  companyRateBasisPoints: number;
  approvedBy: string;
}>;

type TaxAdjustment = Readonly<{ cents: bigint; reference: string }>;

export function taxEstimate(
  entries: readonly JournalEntry[],
  settings: TaxSettings,
  adjustments: readonly TaxAdjustment[],
) {
  const { startsOn, endsOn, companyRateBasisPoints, approvedBy } = settings;
  if (!approvedBy.trim() || startsOn > endsOn ||
      ![startsOn, endsOn].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) ||
      !Number.isSafeInteger(companyRateBasisPoints) ||
      companyRateBasisPoints < 0 || companyRateBasisPoints > 10000) {
    throw new Error("Approved financial-year dates and a valid company tax rate are required.");
  }
  const periodEntries = bookJournal(entries).filter(entry => entry.effectiveDate >= startsOn && entry.effectiveDate <= endsOn);
  const { accounts } = ledgerBalances(periodEntries, endsOn);
  const salesCents = -(accounts.get("sales") ?? 0n);
  const deductionsFromProfit = ["refunds", "tutor_expense", "operating_expense", "processor_fees"] as const;
  const accountingProfitCents = deductionsFromProfit.reduce(
    (profit, account) => profit - (accounts.get(account) ?? 0n), salesCents,
  );
  if (adjustments.some(adjustment => !adjustment.reference.trim())) {
    throw new Error("Every tax adjustment requires a reference.");
  }
  const adjustedProfitCents = adjustments.reduce((profit, adjustment) => profit + adjustment.cents, accountingProfitCents);
  const taxableEstimateCents = adjustedProfitCents > 0n ? adjustedProfitCents : 0n;
  return {
    accountingProfitCents,
    adjustedProfitCents,
    estimatedCompanyTaxCents: (taxableEstimateCents * BigInt(companyRateBasisPoints) + 5000n) / 10000n,
  };
}
