import { eliteSessionsPerLesson, isGuidedConstruction } from "../shared/eliteCourseRules.js";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { lessons, lessonAttempts, fiveQuestionReviews, fiveQuestionSubmissions, eliteTeachingSessions, eliteSessionReports, eliteSessionCovers } from "../drizzle/schema.js";
import { approvedLessons } from "../shared/fiveQuestions.js";

type LessonEnrollment = { id: number; courseId: number; studentId: number; yearLevel: string };

export async function fiveCourse(db: any, row: LessonEnrollment) {
  const course: { id: number; title: string | null; orderIndex: number }[] = await db.select({
    id: lessons.id, title: lessons.title, orderIndex: lessons.orderIndex,
  }).from(lessons).where(eq(lessons.courseId, row.courseId)).orderBy(asc(lessons.orderIndex), asc(lessons.id));
  const rows = course.filter(lesson => lesson.title?.trim().toLowerCase() !== "access verification")
    .map(lesson => ({ ...lesson, guidedConstruction: isGuidedConstruction(row.yearLevel, lesson) }));
  const reviews = await db.select({ lessonId: fiveQuestionReviews.lessonId, decision: fiveQuestionReviews.decision })
    .from(fiveQuestionReviews).innerJoin(fiveQuestionSubmissions, and(eq(fiveQuestionSubmissions.id, fiveQuestionReviews.submissionId),
      eq(fiveQuestionSubmissions.studentId, row.studentId)))
    .where(eq(fiveQuestionReviews.enrollmentId, row.id));
  const approved = approvedLessons(reviews);
  const construction = rows.find(lesson => lesson.guidedConstruction);
  if (construction) {
    approved.delete(construction.id);
    if (await guidedConstructionComplete(db, row, construction.id)) approved.add(construction.id);
  }
  return { course: rows, approved };
}

export async function requireFiveLesson(db: any, row: LessonEnrollment, lessonId: number) {
  const { course, approved } = await fiveCourse(db, row);
  const index = course.findIndex(lesson => lesson.id === lessonId);
  if (index < 0) throw new TRPCError({ code: "NOT_FOUND", message: "Lesson unavailable." });
  if (!course.slice(0, index).every(lesson => approved.has(lesson.id))) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Complete the earlier lessons with your tutor first." });
  }
  return course[index];
}

export async function hasFiveExercisePasses(db: any, row: LessonEnrollment, lessonId: number) {
  const scores: { difficulty: string }[] = await db.selectDistinct({ difficulty: lessonAttempts.difficulty }).from(lessonAttempts)
    .where(and(eq(lessonAttempts.enrollmentId, row.id), eq(lessonAttempts.studentId, row.studentId), eq(lessonAttempts.lessonId, lessonId),
      eq(lessonAttempts.status, "submitted"), gte(lessonAttempts.validScore, 8)));
  return ["easy", "medium", "challenging"].every(level => scores.some(score => score.difficulty === level));
}

async function teachingEvidence(db: any, row: LessonEnrollment, lessonId: number) {
  const now = new Date();
  const sessions: { id: number; startsAt: Date; endsAt: Date }[] = await db.select({
    id: eliteTeachingSessions.id, startsAt: eliteTeachingSessions.startsAt, endsAt: eliteTeachingSessions.endsAt,
  }).from(eliteTeachingSessions).where(and(eq(eliteTeachingSessions.enrollmentId, row.id), eq(eliteTeachingSessions.studentId, row.studentId),
    eq(eliteTeachingSessions.lessonId, lessonId), eq(eliteTeachingSessions.status, "delivered")));
  const deliveredIds = sessions.filter(session =>
    +session.endsAt <= +now && +session.endsAt - +session.startsAt === 3600000).map(session => session.id);
  const reports: { sessionId: number; constructionVerified: boolean | null }[] = deliveredIds.length ? await db.select({
    sessionId: eliteSessionReports.sessionId, constructionVerified: eliteSessionReports.constructionVerified,
  }).from(eliteSessionReports).where(inArray(eliteSessionReports.sessionId, deliveredIds)).orderBy(desc(eliteSessionReports.id)) : [];
  const latestReports = new Map<number, boolean | null>();
  for (const report of reports) {
    if (!latestReports.has(report.sessionId)) latestReports.set(report.sessionId, report.constructionVerified);
  }
  const covers: { status: string }[] = await db.select({ status: eliteSessionCovers.status }).from(eliteSessionCovers)
    .innerJoin(eliteTeachingSessions, eq(eliteTeachingSessions.id, eliteSessionCovers.sessionId))
    .where(and(eq(eliteSessionCovers.enrollmentId, row.id), eq(eliteTeachingSessions.lessonId, lessonId), lte(eliteTeachingSessions.endsAt, now)));
  return {
    teaching: latestReports.size >= eliteSessionsPerLesson,
    constructionVerified: Array.from(latestReports.values()).includes(true),
    returns: covers.every(cover => cover.status === "cancelled" || cover.status === "returned"),
  };
}

export async function guidedConstructionComplete(db: any, row: LessonEnrollment, lessonId: number) {
  const { teaching, constructionVerified, returns } = await teachingEvidence(db, row, lessonId);
  return teaching && constructionVerified && returns;
}

export async function approvalRequirements(db: any, row: LessonEnrollment, lessonId: number) {
  const exercises = await hasFiveExercisePasses(db, row, lessonId);
  const { teaching, returns } = await teachingEvidence(db, row, lessonId);
  return { exercises, teaching, returns };
}
