import { useState } from "react";
import { trpc } from "../lib/trpc";

function dollars(cents: string) {
  const value = BigInt(cents);
  const magnitude = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}AUD ${(magnitude / 100n).toLocaleString("en-AU")}.${(magnitude % 100n).toString().padStart(2, "0")}`;
}

export default function SuperAdminFinance() {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [period, setPeriod] = useState({ start: "", end: "" });
  const report = trpc.finance.report.useQuery(period, { enabled: !!period.start, retry: false });
  const data = report.data;
  return <main className="mx-auto max-w-5xl space-y-6 p-6">
    <h1 className="text-2xl font-bold">Super Admin finance report</h1>
    <form className="flex flex-wrap items-end gap-4" onSubmit={event => {
      event.preventDefault();
      setPeriod({ start, end });
    }}>
      <label className="grid gap-1">Period start<input required type="date" value={start} onChange={e => setStart(e.target.value)}/></label>
      <label className="grid gap-1">Period end<input required type="date" min={start || undefined} value={end} onChange={e => setEnd(e.target.value)}/></label>
      <button className="rounded bg-[#1560B0] px-4 py-2 text-white">View report</button>
    </form>
    {report.isFetching && <p role="status">Loading finance report…</p>}
    {report.error && <p role="alert">{report.error.message}</p>}
    {data && <>
      <section className="space-y-2 rounded border p-4">
        <h2 className="text-lg font-semibold">Draft BAS GST figures</h2>
        <p>Totals use posted GST entries dated within the selected period. Confirm the GST accounting basis and classifications before using these figures for BAS.</p>
        <dl className="space-y-1">
          <div>1A GST on sales <strong>{dollars(data.bas.gstSalesCents)}</strong></div>
          <div>1B GST credits on purchases <strong>{dollars(data.bas.gstPurchasesCents)}</strong></div>
          <div>Net GST <strong>{dollars(data.bas.netGstCents)}</strong></div>
        </dl>
        <p>{data.bas.unclassifiedReceiptCount} staging receipts were posted without a GST classification.</p>
      </section>
      <section className="space-y-2 rounded border p-4">
        <h2 className="text-lg font-semibold">Balances at period end</h2>
        <p>Ledger entries only. Positive balances are debits and negative balances are credits.</p>
        <ul>{data.balances.map(row => <li key={row.account}>{row.account.replaceAll("_", " ")} · {dollars(row.debitNetCents)}</li>)}</ul>
        <h3 className="font-semibold">Tutor amounts posted and unpaid</h3>
        {data.tutorPayables.length ? <ul>{data.tutorPayables.map(row =>
          <li key={row.tutorId}>Tutor #{row.tutorId} · {dollars(row.cents)}</li>)}</ul> : <p>No tutor amounts posted.</p>}
        <h3 className="font-semibold">Bookings awaiting a rate</h3>
        <p>{data.pendingCount} pending{data.pendingCount > 100 ? " · showing the first 100" : ""}</p>
        <ul>{data.pendingBookings.map(row => <li key={row.bookingId}>
          Booking #{row.bookingId} · Tutor #{row.tutorId} · {row.basis.replaceAll("_", " ")} · {row.evidence}
        </li>)}</ul>
      </section>
      <section className="space-y-2 rounded border p-4">
        <h2 className="text-lg font-semibold">Journal entries in this period</h2>
        {data.entries.length ? data.entries.map(entry => <details key={entry.source}>
          <summary>{entry.effectiveDate} · {entry.evidence}</summary>
          <p className="break-all">Source {entry.source}</p>
          <ul>{entry.lines.map((line, index) => <li key={index}>{line.account.replaceAll("_", " ")} ·
            {line.debitCents ? " Debit " + dollars(String(line.debitCents)) : " Credit " + dollars(String(line.creditCents))}
          </li>)}</ul>
        </details>) : <p>No posted entries in this period.</p>}
      </section>
    </>}
  </main>;
}
