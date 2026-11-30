const stagingOrigin = 'https://schrool-platform-staging-3583c1139100.herokuapp.com';
const student = {
  name: 'Year 7 Staging Test Student',
  email: 'apidial+schrool-y7-staging-20261130@gmail.com',
  role: 'student',
  accountStatus: 'active',
};
const courseId = 3;
const courseTitle = 'Math II Year 7';
const termsVersion = 'staging-test-fixture';
const yearLevel = 'year7';
const tier = 'standard';

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function run() {
  const [mode, ...extra] = process.argv.slice(2);
  assert(['--check', '--preview', '--apply'].includes(mode) && extra.length === 0,
    'Usage: node scripts/setup-y7-staging-student.mjs --check|--preview|--apply');
  if (mode === '--check') {
    console.log('Checked Year 7 staging fixture script. No database connection made.');
    return;
  }

  assert(process.env.APP_BASE_URL?.trim() === stagingOrigin &&
    process.env.DATABASE_URL && process.env.DATABASE_URL === process.env.JAWSDB_URL,
    'Staging configuration check failed.');

  const { eq } = await import('drizzle-orm');
  const { courses, enrollments, lessons, users } = await import('../dist-server/drizzle/schema.js');
  const { getDb } = await import('../dist-server/server/db.js');
  const db = await getDb();
  assert(db, 'Staging database connection unavailable.');

  const result = await db.transaction(async tx => {
    const [course] = await tx.select().from(courses).where(eq(courses.id, courseId)).for('update');
    assert(course?.title === courseTitle, 'Expected Year 7 staging course was not found.');
    const courseLessons = await tx.select({ orderIndex: lessons.orderIndex }).from(lessons)
      .where(eq(lessons.courseId, courseId));
    const positions = new Set(courseLessons.map(lesson => lesson.orderIndex));
    assert(courseLessons.length === 28 &&
      Array.from({ length: 28 }, (_, i) => i + 1).every(i => positions.has(i)),
      'Expected all 28 Year 7 lessons on staging.');

    const [existing] = await tx.select().from(users).where(eq(users.email, student.email));
    if (existing) {
      assert(existing.email === student.email && existing.name === student.name &&
        existing.role === student.role && existing.accountStatus === student.accountStatus,
        'The email belongs to a different or inactive account. Verify it before proceeding.');
      const records = await tx.select().from(enrollments).where(eq(enrollments.studentId, existing.id));
      assert(records.length === 1, 'Existing student enrolments need review.');
      const [record] = records;
      const now = Date.now();
      assert(record.courseId === courseId && record.yearLevel === yearLevel && record.tier === tier &&
        record.termsVersion === termsVersion && record.status === 'active' && record.paymentStatus === 'paid' &&
        record.acceptedAt?.getTime() <= now && record.activatedAt?.getTime() <= now &&
        record.accessEndsAt?.getTime() > now, 'Existing test enrolment differs or has expired.');
      return `Year 7 staging test enrolment #${record.id} already active for ${student.email}.`;
    }

    if (mode === '--preview') {
      return `PREVIEW: would create ${student.email} and one active Year 7 Standard staging test enrolment (course ID ${courseId}). No changes made.`;
    }

    const now = new Date();
    const accessEndsAt = new Date(now);
    accessEndsAt.setUTCFullYear(now.getUTCFullYear() + 1);
    const [{ id: studentId }] = await tx.insert(users).values(student).$returningId();
    const [{ id: enrollmentId }] = await tx.insert(enrollments).values({
      studentId,
      courseId,
      yearLevel,
      studentName: student.name,
      tier,
      status: 'active',
      paymentStatus: 'paid',
      agreedTotalCents: 0,
      termsVersion,
      acceptedAt: now,
      activatedAt: now,
      accessEndsAt,
    }).$returningId();
    return `Created Year 7 Standard staging test enrolment #${enrollmentId} for ${student.email} (student ID ${studentId}).`;
  });

  console.log(result);
  console.log('No Stripe request or sign-in email was sent.');
}

run().then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  if (error.cause?.code) console.error('Database error code:', error.cause.code);
  process.exit(1);
});
