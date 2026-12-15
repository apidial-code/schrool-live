import { TRPCError } from "@trpc/server";
import { asc, count, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { financeJournal, tutorEarningSources } from "../../drizzle/schema.js";
import { protectedProcedure, router } from "../_core/trpc.js";
import { getDb } from "../db.js";
import { financePostingEnabled } from "../finance/posting.js";
import { financeReport } from "../finance/report.js";

const day = z.string().date();
const maxReportRows = 5000;
const superAdmin = protectedProcedure.use(({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "no-store");
  if (ctx.user.role !== "super_admin" || ctx.user.accountStatus !== "active") {
    throw new TRPCError({ code: "FORBIDDEN", message: "Active Super Admin access required." });
  }
  if (!financePostingEnabled()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The staging finance ledger is disabled." });
  }
  return next();
});

export const financeRouter = router({
  report: superAdmin.input(z.object({ start: day, end: day }).strict().refine(
    ({ start, end }) => start <= end, "Start date must be on or before end date.",
  )).query(async ({ input }) => {
    const db = await getDb();
    const end = input.end;
    // Read one consistent snapshot for the report and its pending counts.
    return db.transaction(async (tx: any) => {
      const journal: (typeof financeJournal.$inferSelect)[] = await tx.select().from(financeJournal)
        .where(sql`JSON_UNQUOTE(JSON_EXTRACT(${financeJournal.entryJson}, '$.effectiveDate')) <= ${end}`)
        .orderBy(asc(financeJournal.source)).limit(maxReportRows + 1);
      if (journal.length > maxReportRows) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The ledger exceeds the current report limit." });
      }
      const pendingFilter = sql`${lte(tutorEarningSources.effectiveDate, end)} AND NOT EXISTS (
        SELECT 1 FROM ${financeJournal} WHERE ${financeJournal.source} =
        CONCAT('tutor-earning:booking:', ${tutorEarningSources.bookingId})
        AND JSON_UNQUOTE(JSON_EXTRACT(${financeJournal.entryJson}, '$.effectiveDate')) <= ${end}
      )`;
      const [pending] = await tx.select({ total: count() }).from(tutorEarningSources).where(pendingFilter);
      const pendingBookings: (typeof tutorEarningSources.$inferSelect)[] = await tx.select()
        .from(tutorEarningSources).where(pendingFilter)
        .orderBy(asc(tutorEarningSources.effectiveDate), asc(tutorEarningSources.bookingId)).limit(100);
      return {
        ...financeReport(journal.map(row => JSON.parse(row.entryJson)), input.start, end),
        pendingCount: Number(pending.total),
        pendingBookings,
      };
    });
  }),
});
