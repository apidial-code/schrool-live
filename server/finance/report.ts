import { bookJournal, ledgerBalances, type JournalEntry } from "./ledger.js";

export function financeReport(entries: readonly JournalEntry[], start: string, end: string) {
  const book = bookJournal(entries);
  const period = book.filter(entry => entry.effectiveDate >= start && entry.effectiveDate <= end);
  const { accounts } = ledgerBalances(period, end);
  const balances = ledgerBalances(book, end);
  const gstSales = -(accounts.get("gst_collected") ?? 0n);
  const gstPurchases = accounts.get("gst_credits") ?? 0n;
  const unclassified = period.filter(entry => entry.source.startsWith("stripe-test-receipt:"));
  return {
    balances: [...balances.accounts].map(([account, value]) => ({ account, debitNetCents: value.toString() })),
    tutorPayables: [...balances.tutorOutstanding].map(([tutorId, cents]) => ({ tutorId, cents: cents.toString() })),
    bas: {
      gstSalesCents: gstSales.toString(),
      gstPurchasesCents: gstPurchases.toString(),
      netGstCents: (gstSales - gstPurchases).toString(),
      unclassifiedReceiptCount: unclassified.length,
    },
    entries: period,
  };
}
