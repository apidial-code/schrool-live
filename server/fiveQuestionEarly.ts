import { and, asc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { eliteTeachingSessions as sessions, fiveQuestionEarlyWork as earlyWork } from "../drizzle/schema.js";
import { completedQuestion } from "../shared/fiveQuestions.js";

type LessonOwner = { id: number; studentId: number };
const earlySubmission = z.object({
  work: z.array(completedQuestion).min(2).max(3),
  sentAt: z.string(),
  feedback: z.object({ authorId: z.number(), text: z.string(), sentAt: z.string() }).optional(),
});
export const earlyHistory = z.array(earlySubmission).max(2);

export async function earlyRecord(db: any, owner: LessonOwner, lessonId: number) {
  const [record]: (typeof earlyWork.$inferSelect)[] = await db.select().from(earlyWork).where(and(
    eq(earlyWork.enrollmentId, owner.id), eq(earlyWork.lessonId, lessonId), eq(earlyWork.studentId, owner.studentId),
  )).limit(1);
  return record;
}

export async function fiveQuestionWindows(db: any, owner: LessonOwner, lessonId: number, now = Date.now()) {
  const bookings: (typeof sessions.$inferSelect)[] = await db.select().from(sessions).where(and(
    eq(sessions.enrollmentId, owner.id), eq(sessions.lessonId, lessonId), eq(sessions.studentId, owner.studentId),
    inArray(sessions.status, ["scheduled", "delivered"]),
  )).orderBy(asc(sessions.startsAt), asc(sessions.id));
  const [first, second] = bookings;
  const timingKnown = bookings.length === 2 && +first.endsAt <= +second.startsAt;
  return {
    canInvite: timingKnown && now >= +first.startsAt && now < +second.startsAt,
    canSendEarly: timingKnown && first.status === "delivered" && now >= +first.endsAt && now < +second.startsAt,
    finalOpen: timingKnown && first.status === "delivered" && now >= +second.startsAt,
    sessionTwoStartsAt: timingKnown ? second.startsAt : null,
  };
}
