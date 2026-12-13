import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import type * as schema from "../../drizzle/schema.js";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  eliteAllocations, enrollments, lessonAttempts, lessonQuestions, lessons,
  parentStudentLinks, revisionAssignments, users,
} from "../../drizzle/schema.js";
import { accessPeriodOpen } from "../../shared/courseAccessPeriod.js";
import { hasPassedRevision, pilotRevisionRoutes } from "../../shared/revisionPolicy.js";
import { protectedProcedure, router } from "../_core/trpc.js";
import { getDb } from "../db.js";

function routeFor(courseId: number | null, coreLessonId?: number) {
  return pilotRevisionRoutes.find(route => route.coreCourseId === courseId &&
    (coreLessonId === undefined || route.coreLessonId === coreLessonId));
}
function requiredRoute(courseId: number | null, coreLessonId?: number) {
  const route = routeFor(courseId, coreLessonId);
  if (!route) throw notFound();
  return route;
}

// Older assignments are stored with a zero lesson ID and use the original route for their course.
function matchesAssignment(route: ReturnType<typeof requiredRoute>) {
  return routeFor(route.coreCourseId)?.coreLessonId === route.coreLessonId
    ? inArray(revisionAssignments.coreLessonId, [0, route.coreLessonId])
    : eq(revisionAssignments.coreLessonId, route.coreLessonId);
}

const enrollmentInput = z.object({
  enrollmentId: z.number().int().positive().safe(),
  coreLessonId: z.number().int().positive().safe().optional(),
});
const active = and(inArray(enrollments.courseId, pilotRevisionRoutes.map(route => route.coreCourseId)), eq(enrollments.status, "active"),
  eq(enrollments.paymentStatus, "paid"), eq(enrollments.tier, "elite"));
const notFound = () => new TRPCError({ code: "NOT_FOUND", message: "Revision assignment unavailable." });

const pilot = protectedProcedure.use(async ({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "no-store");
  if (process.env.APP_BASE_URL?.trim() !== "https://schrool-platform-staging-3583c1139100.herokuapp.com" ||
      ctx.user.accountStatus !== "active") throw notFound();
  const db: MySql2Database<typeof schema> | undefined = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
  return next({ ctx: { ...ctx, db } });
});

const teacher = pilot.use(({ ctx, next }) => {
  if (ctx.user.role !== "teacher") throw notFound();
  return next();
});

const student = pilot.input(enrollmentInput).use(async ({ ctx, input, next }) => {
  if (ctx.user.role !== "student") throw notFound();
  const [enrolment] = await ctx.db.select({ courseId: enrollments.courseId }).from(enrollments)
    .where(and(active, eq(enrollments.id, input.enrollmentId), eq(enrollments.studentId, ctx.user.id))).limit(1);
  if (!enrolment) throw notFound();
  const route = requiredRoute(enrolment.courseId, input.coreLessonId);
  const [entry] = await ctx.db.select({
    id: revisionAssignments.id, reason: revisionAssignments.reason,
    completedAt: revisionAssignments.completedAt, accessEndsAt: enrollments.accessEndsAt,
  }).from(revisionAssignments).innerJoin(enrollments, eq(enrollments.id, revisionAssignments.enrollmentId))
    .where(and(active, eq(enrollments.id, input.enrollmentId), eq(enrollments.studentId, ctx.user.id), matchesAssignment(route))).limit(1);
  if (!entry || !accessPeriodOpen("elite", entry.accessEndsAt, Date.now())) throw notFound();
  return next({ ctx: { ...ctx, entry, route } });
});

async function questions(db: MySql2Database<typeof schema>, lessonId: number) {
  const rows = await db.select({
    id: lessonQuestions.id, question: lessonQuestions.questionText, options: lessonQuestions.optionsJson,
    answer: lessonQuestions.correctAnswer, diagram: lessonQuestions.diagram,
    solutionVideoId: lessonQuestions.solutionVideoId,
  }).from(lessonQuestions).where(and(eq(lessonQuestions.lessonId, lessonId),
    eq(lessonQuestions.difficulty, "easy"))).orderBy(asc(lessonQuestions.orderIndex));
  if (rows.length !== 10) throw notFound();
  return rows.map(row => {
    const options = z.array(z.string()).min(2).parse(JSON.parse(row.options)).sort();
    if (!options.includes(row.answer) || new Set(options).size !== options.length) throw notFound();
    return { ...row, options };
  });
}

export const revisionRouter = router({
  roster: teacher.query(async ({ ctx }) => {
    const rows = await ctx.db.select({
      enrollmentId: enrollments.id, studentName: enrollments.studentName, accessEndsAt: enrollments.accessEndsAt,
      courseId: enrollments.courseId,
      assignmentId: revisionAssignments.id, assignedCoreLessonId: revisionAssignments.coreLessonId, completedAt: revisionAssignments.completedAt,
    }).from(eliteAllocations).innerJoin(enrollments, eq(enrollments.id, eliteAllocations.enrollmentId))
      .innerJoin(users, and(eq(users.id, enrollments.studentId), eq(users.role, "student"), eq(users.accountStatus, "active")))
      .leftJoin(revisionAssignments, eq(revisionAssignments.enrollmentId, enrollments.id))
      .where(and(active, eq(eliteAllocations.teacherId, ctx.user.id))).orderBy(asc(enrollments.studentName));
    const eligible = rows.filter(row => accessPeriodOpen("elite", row.accessEndsAt, Date.now()));
    const byEnrolment = new Map<number, typeof eligible>();
    for (const row of eligible) {
      const entries = byEnrolment.get(row.enrollmentId) ?? [];
      entries.push(row);
      byEnrolment.set(row.enrollmentId, entries);
    }
    const roster = Array.from(byEnrolment.values()).flatMap(entries => {
      const first = entries[0];
      return pilotRevisionRoutes.filter(route => route.coreCourseId === first.courseId).map(route => {
        const assignment = entries.find(row => row.assignedCoreLessonId === route.coreLessonId ||
          (row.assignedCoreLessonId === 0 && routeFor(first.courseId)?.coreLessonId === route.coreLessonId));
        return { ...first, route, assignmentId: assignment?.assignmentId ?? null, completedAt: assignment?.completedAt ?? null };
      });
    });
    const pending = Array.from(new Set(roster.filter(row => !row.assignmentId).map(row => row.enrollmentId)));
    const reviews = new Map<string, { firstEasyBelowPass: boolean; repeatedLevels: string[] }>();
    if (pending.length) {
      const attempts = await ctx.db.select({
        enrollmentId: lessonAttempts.enrollmentId, difficulty: lessonAttempts.difficulty,
        lessonId: lessonAttempts.lessonId, courseId: enrollments.courseId,
        validScore: lessonAttempts.validScore,
      }).from(lessonAttempts)
        .innerJoin(enrollments, and(eq(enrollments.id, lessonAttempts.enrollmentId),
          eq(enrollments.studentId, lessonAttempts.studentId)))
        .where(and(inArray(lessonAttempts.enrollmentId, pending),
          inArray(lessonAttempts.lessonId, pilotRevisionRoutes.map(route => route.coreLessonId)), eq(lessonAttempts.status, "submitted"),
          isNotNull(lessonAttempts.submittedAt), isNotNull(lessonAttempts.validScore)))
        .orderBy(asc(lessonAttempts.submittedAt), asc(lessonAttempts.id));
      const counts = new Map<string, number>();
      for (const attempt of attempts) {
        if (!routeFor(attempt.courseId, attempt.lessonId)) continue;
        const reviewKey = `${attempt.enrollmentId}:${attempt.lessonId}`;
        const key = `${reviewKey}:${attempt.difficulty}`;
        const count = (counts.get(key) ?? 0) + 1;
        counts.set(key, count);
        const firstEasyBelowPass = attempt.difficulty === "easy" && count === 1 &&
          attempt.validScore !== null && !hasPassedRevision(attempt.validScore);
        if (!firstEasyBelowPass && count !== 4) continue;
        const review = reviews.get(reviewKey) ?? { firstEasyBelowPass: false, repeatedLevels: [] };
        if (firstEasyBelowPass) review.firstEasyBelowPass = true;
        if (count === 4) review.repeatedLevels.push(attempt.difficulty);
        reviews.set(reviewKey, review);
      }
    }
    return roster.map(row => ({ ...row, review: row.assignmentId ? null :
      reviews.get(`${row.enrollmentId}:${row.route.coreLessonId}`) ?? null }));
  }),
  assign: teacher.input(enrollmentInput).mutation(async ({ ctx, input }) => {
    const [enrolment] = await ctx.db.select({ courseId: enrollments.courseId }).from(enrollments)
      .innerJoin(eliteAllocations, eq(eliteAllocations.enrollmentId, enrollments.id))
      .where(and(active, eq(enrollments.id, input.enrollmentId),
        eq(eliteAllocations.teacherId, ctx.user.id))).limit(1);
    if (!enrolment) throw notFound();
    const recommendation = requiredRoute(enrolment.courseId, input.coreLessonId);
    const storedCoreLessonId = routeFor(enrolment.courseId)?.coreLessonId === recommendation.coreLessonId
      ? 0 : recommendation.coreLessonId;
    await ctx.db.execute(sql`
      INSERT INTO revision_assignments (enrollment_id, core_lesson_id, reason)
      SELECT e.id, ${storedCoreLessonId}, ${recommendation.reason}
      FROM elite_allocations a
      JOIN enrollments e ON e.id = a.enrollment_id
      JOIN users u ON u.id = e.student_id AND u.role = 'student' AND u.account_status = 'active'
      WHERE e.id = ${input.enrollmentId} AND a.teacher_id = ${ctx.user.id}
        AND e.course_id = ${recommendation.coreCourseId} AND e.tier = 'elite' AND e.status = 'active' AND e.payment_status = 'paid'
        AND (e.access_ends_at IS NULL OR e.access_ends_at > CURRENT_TIMESTAMP)
      ON DUPLICATE KEY UPDATE completed_at = revision_assignments.completed_at
    `);
    const [entry] = await ctx.db.select({ id: revisionAssignments.id })
      .from(revisionAssignments)
      .innerJoin(eliteAllocations, eq(eliteAllocations.enrollmentId, revisionAssignments.enrollmentId))
      .where(and(eq(revisionAssignments.enrollmentId, input.enrollmentId),
        eq(eliteAllocations.teacherId, ctx.user.id), matchesAssignment(recommendation))).limit(1);
    if (!entry) throw notFound();
  }),
  family: pilot.query(async ({ ctx }) => {
    if (ctx.user.role !== "parent") throw notFound();
    const rows = await ctx.db.select({
      enrollmentId: enrollments.id, studentName: enrollments.studentName, courseId: enrollments.courseId,
      reason: revisionAssignments.reason, completedAt: revisionAssignments.completedAt,
      coreLessonId: revisionAssignments.coreLessonId,
    }).from(revisionAssignments).innerJoin(enrollments, eq(enrollments.id, revisionAssignments.enrollmentId))
      .innerJoin(parentStudentLinks, and(eq(parentStudentLinks.studentId, enrollments.studentId),
        eq(parentStudentLinks.parentId, ctx.user.id), eq(parentStudentLinks.status, "active"),
        isNotNull(parentStudentLinks.verifiedAt)))
      .where(and(inArray(enrollments.courseId, pilotRevisionRoutes.map(route => route.coreCourseId)),
        eq(enrollments.parentId, ctx.user.id)));
    return rows.map(row => {
      const route = requiredRoute(row.courseId, row.coreLessonId || undefined);
      return { ...row, coreLessonId: route.coreLessonId, title: route.title };
    });
  }),
  availability: pilot.input(enrollmentInput).query(async ({ ctx, input }) => {
    if (ctx.user.role !== "student") return null;
    const route = input.coreLessonId === undefined
      ? routeFor(5)
      : pilotRevisionRoutes.find(candidate =>
          candidate.coreCourseId !== 3 && candidate.coreLessonId === input.coreLessonId);
    if (!route) return null;
    const [row] = await ctx.db.select({ accessEndsAt: enrollments.accessEndsAt })
      .from(revisionAssignments).innerJoin(enrollments, eq(enrollments.id, revisionAssignments.enrollmentId))
      .where(and(active, eq(enrollments.id, input.enrollmentId),
        eq(enrollments.studentId, ctx.user.id), eq(enrollments.courseId, route.coreCourseId), matchesAssignment(route))).limit(1);
    return row && accessPeriodOpen("elite", row.accessEndsAt, Date.now()) ? route.coreLessonId : null;
  }),
  open: student.query(async ({ ctx }) => {
    const recommendation = ctx.route;
    const [lesson] = await ctx.db.select().from(lessons).where(and(eq(lessons.id, recommendation.lessonId),
      eq(lessons.courseId, recommendation.courseId))).limit(1);
    if (!lesson?.bunnyLibraryId || !lesson.bunnyVideoId) throw notFound();
    return {
      title: recommendation.title, coreLessonId: recommendation.coreLessonId, reason: ctx.entry.reason, completedAt: ctx.entry.completedAt,
      video: `https://iframe.mediadelivery.net/embed/${lesson.bunnyLibraryId}/${lesson.bunnyVideoId}`,
      questions: ctx.entry.completedAt ? [] : (await questions(ctx.db, recommendation.lessonId)).map(({ answer, solutionVideoId, ...question }) => ({
        ...question,
        solutionUrl: recommendation.coreCourseId !== 3 && solutionVideoId
          ? `https://iframe.mediadelivery.net/embed/${lesson.bunnyLibraryId}/${solutionVideoId}`
          : null,
      })),
    };
  }),
  submit: student.input(z.object({ answers: z.array(z.number().int().nonnegative()).length(10) }))
    .mutation(async ({ ctx, input }) => {
      if (ctx.entry.completedAt) return { passed: true };
      const rows = await questions(ctx.db, ctx.route.lessonId);
      if (rows.some((row, index) => input.answers[index] >= row.options.length)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Choose an answer for every question." });
      }
      const passed = hasPassedRevision(rows.filter((row, index) => row.options[input.answers[index]] === row.answer).length);
      if (passed) await ctx.db.update(revisionAssignments).set({ completedAt: new Date() })
        .where(and(eq(revisionAssignments.id, ctx.entry.id), isNull(revisionAssignments.completedAt)));
      return { passed };
    }),
});
