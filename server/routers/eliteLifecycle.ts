import { requireMatchingEliteAgreement } from "../eliteCourseAgreement.js";
import { eliteCourseRules, eliteSessionsPerLesson } from "../../shared/eliteCourseRules.js";
import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { enrollments, lessonAttempts, studentFileEntries, eliteTeachingSessions, eliteSessionReports, eliteReplacements, eliteScheduleLock, eliteSessionCovers } from "../../drizzle/schema.js";
import { adminProcedure, router } from "../_core/trpc.js";
import { getDb } from "../db.js";
import { getSignInOrigin } from "../_core/signInEmail.js";
import { sydneyDate } from "../../shared/standardSupport.js";

import { teachingComplete } from "../../shared/eliteReplacement.js";
import { fiveCourse } from "../fiveQuestionAccess.js";

const adminChange = adminProcedure.use(async ({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "no-store");
  if (ctx.user.accountStatus !== "active" || ctx.req.headers.origin !== getSignInOrigin())
    throw new TRPCError({ code: "FORBIDDEN", message: "Active Admin access and a valid origin are required." });
  return next();
});
export const eliteLifecycleRouter = router({
  update: adminChange.input(z.discriminatedUnion("action", [
    z.object({ action: z.literal("completion_access"), enrollmentId: z.number().int().positive().safe() }).strict(),
    z.object({ action: z.literal("complete"), enrollmentId: z.number().int().positive().safe(),
      teachingConfirmed: z.literal(true), tutorApprovalConfirmed: z.literal(true),
      questionsConfirmed: z.literal(true), evidence: z.string().trim().min(30).max(3000),
    }).strict(),
  ])).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    return db.transaction(async (tx: any) => {
      await tx.select().from(eliteScheduleLock).where(eq(eliteScheduleLock.id,1)).for("update");
      const [row] = await tx.select().from(enrollments).where(eq(enrollments.id, input.enrollmentId)).limit(1).for("update");
      const rules = row && eliteCourseRules(row.yearLevel);
      if (!row || !rules || row.tier !== "elite" ||
          row.paymentStatus !== "paid" || !row.studentId || !row.courseId || !row.acceptedAt || !row.activatedAt)
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "An activated, paid Elite enrolment on a supported course is required." });
      // Serialize with exercise writes and make repeated submissions harmless.
      if (input.action === "complete" && row.status === "completed") return { status: "completed" };
      if (row.status !== "active")
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This enrolment is not active." });
      if (input.action === "completion_access" && row.accessEndsAt === null) return { status: "active" };
      requireMatchingEliteAgreement(row.agreementSnapshot, rules.sessionCount);
      let content = "Elite access corrected to end on confirmed course completion. Previous recorded expiry: " +
        (row.accessEndsAt?.toISOString() ?? "none") + ". Accepted agreement retained unchanged.";
      const now = new Date();
      if (input.action === "complete") {
        const { course, approved } = await fiveCourse(tx, row);
        if (course.length !== rules.lessonCount)
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: `The ${rules.lessonCount}-lesson course must be available before completion can be recorded.` });
        const construction = course.find(lesson => lesson.guidedConstruction);
        if (construction && !approved.has(construction.id)) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Construction in Geometry requires a verified independent construction and both teaching reports." });
        }
        const scoredLessons = course.filter(lesson => !lesson.guidedConstruction);
        if (!scoredLessons.every(lesson => approved.has(lesson.id)))
          throw new TRPCError({code:"PRECONDITION_FAILED",message:`The regular tutor must approve the recorded five-question work for each lesson that requires it.`});
        const scores: { lessonId: number; difficulty: string }[] = await tx.selectDistinct({ lessonId: lessonAttempts.lessonId, difficulty: lessonAttempts.difficulty })
          .from(lessonAttempts).where(and(eq(lessonAttempts.enrollmentId,row.id),
            eq(lessonAttempts.studentId,row.studentId), eq(lessonAttempts.status,"submitted"),
            gte(lessonAttempts.validScore,8), inArray(lessonAttempts.lessonId,scoredLessons.map(l => l.id))));
        if (!scoredLessons.every(l => ["easy","medium","challenging"].every(level =>
          scores.some(s => s.lessonId === l.id && s.difficulty === level))))
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: `Each scored lesson must have valid passes at all three difficulties.` });
        const teaching: typeof eliteTeachingSessions.$inferSelect[] = await tx.select()
          .from(eliteTeachingSessions).where(and(eq(eliteTeachingSessions.enrollmentId,row.id),
            eq(eliteTeachingSessions.studentId,row.studentId)));
        const reports: { sessionId:number }[] = teaching.length ? await tx.selectDistinct({sessionId:eliteSessionReports.sessionId}).from(eliteSessionReports)
          .where(inArray(eliteSessionReports.sessionId,teaching.map(s=>s.id))) : [];
        const replacements=await tx.select().from(eliteReplacements).where(eq(eliteReplacements.enrollmentId,row.id));
        if(!teachingComplete(teaching, replacements, reports.map(r => r.sessionId), course.map(l => l.id), eliteSessionsPerLesson, now.getTime()))
          throw new TRPCError({code:"PRECONDITION_FAILED",message:`All ${rules.sessionCount} teaching hours must be delivered and documented, two per lesson, including approved replacements for missed bookings.`});
        const covers=await tx.select().from(eliteSessionCovers).where(eq(eliteSessionCovers.enrollmentId,row.id));
        if(covers.some((c:any)=>!["cancelled","returned"].includes(c.status)))
          throw new TRPCError({code:"PRECONDITION_FAILED",message:"The regular tutor must review all exceptional covering reports and return notes before course completion."});
        content = "Elite course completion confirmed by Admin. Teaching requirements, tutor approval and required lesson work confirmed. Evidence: " +
          input.evidence + ". Learning access closed. Optional internal discussions do not reopen learning access.";
      }
      await tx.insert(studentFileEntries).values({ enrollmentId: row.id, authorId: ctx.user.id,
        requestId: randomUUID(), kind: "note", entryDate: sydneyDate(now), minutes: 0, content });
      await tx.update(enrollments).set(input.action === "complete"
        ? { status: "completed", accessEndsAt: now }
        : { accessEndsAt: null }).where(eq(enrollments.id,row.id));
      return { status: input.action === "complete" ? "completed" : "active" };
    });
  }),
});
