import { and, asc, eq, inArray } from "drizzle-orm";
import { eliteTeachingSessions as sessions } from "../drizzle/schema.js";

export async function sessionTwoHasStarted(
  db: any, owner: { id: number; studentId: number }, lessonId: number, now = Date.now(),
) {
  const bookings: (typeof sessions.$inferSelect)[] = await db.select().from(sessions).where(and(
    eq(sessions.enrollmentId, owner.id), eq(sessions.lessonId, lessonId), eq(sessions.studentId, owner.studentId),
    inArray(sessions.status, ["scheduled", "delivered"]),
  )).orderBy(asc(sessions.startsAt), asc(sessions.id));
  const [first, second] = bookings;
  return bookings.length === 2 && first.status === "delivered" &&
    +first.endsAt <= +second.startsAt && now >= +second.startsAt;
}
