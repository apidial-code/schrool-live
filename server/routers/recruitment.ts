import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray } from "drizzle-orm";
import { int, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";
import { z } from "zod";
import { getDb } from "../db.js";
import { adminProcedure, publicProcedure, router } from "../_core/trpc.js";
import { sendRecruitmentReply } from "../recruitmentEmail.js";

const roles = z.enum(["consultant", "tutor"]);
const statuses = z.enum(["new", "in_review", "sending", "replied", "closed"]);
const applications = mysqlTable("recruitment_applications", {
  id: varchar("id", { length: 36 }).primaryKey(),
  role: varchar("role", { length: 16 }).notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 254 }).notNull(),
  location: varchar("location", { length: 160 }).notNull(),
  experience: text("experience").notNull(),
  roleDetail: text("role_detail").notNull(),
  availability: text("availability").notNull(),
  source: varchar("source", { length: 40 }),
  status: varchar("status", { length: 16 }).notNull().default("new"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  replyBody: text("reply_body"),
  repliedBy: int("replied_by"),
  repliedAt: timestamp("replied_at"),
});

const admin = adminProcedure.use(async ({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "no-store");
  if (ctx.user.accountStatus !== "active") throw new TRPCError({ code: "FORBIDDEN" });
  return next({ ctx: { ...ctx, db: await getDb() } });
});

export const recruitmentRouter = router({
  submitApplication: publicProcedure.input(z.object({
    id: z.string().uuid(),
    role: roles,
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254),
    location: z.string().trim().min(1).max(160),
    experience: z.string().trim().min(1).max(2000),
    roleDetail: z.string().trim().min(1).max(1200),
    availability: z.string().trim().min(1).max(1000),
    source: z.string().regex(/^[a-z0-9_-]{1,40}$/).optional(),
  })).mutation(async ({ input, ctx }) => {
    ctx.res.setHeader("Cache-Control", "no-store");
    const db = await getDb();
    await db.insert(applications).values(input).onDuplicateKeyUpdate({
      set: { id: input.id },
    });
    return { received: true };
  }),
  list: admin.input(z.object({
    role: roles.optional(),
    status: statuses.optional(),
    page: z.number().int().min(0).max(10000),
  })).query(async ({ input, ctx }): Promise<Array<typeof applications.$inferSelect>> => {
    return ctx.db.select().from(applications).where(and(
      input.role ? eq(applications.role, input.role) : undefined,
      input.status ? eq(applications.status, input.status) : undefined,
    )).orderBy(desc(applications.createdAt), desc(applications.id)).limit(25).offset(input.page * 25);
  }),
  setStatus: admin.input(z.object({
    id: z.string().uuid(),
    status: z.enum(["in_review", "closed"]),
  })).mutation(async ({ input, ctx }) => {
    await ctx.db.update(applications).set({ status: input.status }).where(and(
      eq(applications.id, input.id),
      inArray(applications.status, input.status === "in_review"
        ? ["new", "in_review"] : ["new", "in_review", "replied"]),
    ));
    return { saved: true };
  }),
  reply: admin.input(z.object({
    id: z.string().uuid(),
    message: z.string().trim().min(1).max(4000),
  })).mutation(async ({ input, ctx }) => {
    const [application] = await ctx.db.select().from(applications)
      .where(eq(applications.id, input.id)).limit(1);
    if (!application) throw new TRPCError({ code: "NOT_FOUND" });

    const [claim] = await ctx.db.update(applications).set({
      status: "sending", replyBody: input.message, repliedBy: ctx.user.id,
    }).where(and(eq(applications.id, input.id), inArray(applications.status, ["new", "in_review"])));
    if (claim.affectedRows !== 1) throw new TRPCError({
      code: "CONFLICT", message: "Refresh the inbox to check the application’s current status.",
    });

    try {
      const accepted = await sendRecruitmentReply(application.email, application.role, input.message);
      if (!accepted) {
        await ctx.db.update(applications).set({
          status: "in_review", replyBody: null, repliedBy: null,
        }).where(eq(applications.id, input.id));
        return { sent: false };
      }
      await ctx.db.update(applications).set({ status: "replied", repliedAt: new Date() })
        .where(eq(applications.id, input.id));
      return { sent: true };
    } catch {
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Delivery status is uncertain. Check the email provider’s activity before resending.",
      });
    }
  }),
});
