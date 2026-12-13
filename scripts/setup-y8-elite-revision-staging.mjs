const [mode, ...extra] = process.argv.slice(2);
const origin = 'https://schrool-platform-staging-3583c1139100.herokuapp.com';
const studentName = 'Year 8 Circumference Test';
const email = 'apidial+year8circumferencetest@gmail.com';
const fixture = 'staging-year8-elite-revision-fixture';

function check(condition, message) {
  if (!condition) throw new Error(message);
}

async function run() {
  check(!extra.length && ['--check', '--preview', '--apply'].includes(mode),
    'Use --check, --preview or --apply.');
  if (mode === '--check') {
    console.log('Checked Year 8 Elite staging fixture.');
    return;
  }
  check(process.env.APP_BASE_URL?.trim() === origin && process.env.DATABASE_URL &&
    process.env.DATABASE_URL === process.env.JAWSDB_URL, 'Staging configuration check failed.');

  const { and, eq } = await import('drizzle-orm');
  const { getDb } = await import('../dist-server/server/db.js');
  const { courses, lessons, users, enrollments, eliteAllocations, parentStudentLinks } =
    await import('../dist-server/drizzle/schema.js');
  const db = await getDb();
  check(db, 'Staging database is unavailable.');

  const message = await db.transaction(async tx => {
    const [course] = await tx.select().from(courses).where(eq(courses.id, 4)).for('update');
    check(course?.title === 'Math III Year 8', 'Year 8 course mismatch.');
    const [lesson] = await tx.select().from(lessons).where(eq(lessons.id, 69));
    check(lesson?.courseId === 4 && lesson.orderIndex === 16 &&
      lesson.title === 'Circumference of Circles', 'Year 8 Lesson 16 mismatch.');

    const references = await tx.select().from(enrollments).where(and(
      eq(enrollments.studentName, 'Year 9 Measurement Error Test'), eq(enrollments.courseId, 5),
      eq(enrollments.tier, 'elite'), eq(enrollments.status, 'active'), eq(enrollments.paymentStatus, 'paid')));
    check(references.length === 1 && references[0].studentId, 'Expected one active Year 9 Elite test enrolment.');
    const reference = references[0];
    const [allocation] = await tx.select().from(eliteAllocations)
      .where(eq(eliteAllocations.enrollmentId, reference.id));
    check(allocation, 'The Year 9 test enrolment has no assigned tutor.');
    const parents = await tx.select().from(parentStudentLinks).where(and(
      eq(parentStudentLinks.studentId, reference.studentId), eq(parentStudentLinks.status, 'active')));
    check(parents.length === 1, 'Expected one active parent link for the Year 9 test student.');
    const parentId = parents[0].parentId;

    const [existing] = await tx.select().from(users).where(eq(users.email, email));
    if (existing) {
      check(existing.name === studentName && existing.role === 'student' &&
        existing.accountStatus === 'active', 'The test email belongs to a different account.');
      const records = await tx.select().from(enrollments).where(eq(enrollments.studentId, existing.id));
      check(records.length === 1, 'The test account enrolments need review.');
      const [record] = records;
      const [assigned] = await tx.select().from(eliteAllocations)
        .where(eq(eliteAllocations.enrollmentId, record.id));
      const [link] = await tx.select().from(parentStudentLinks).where(and(
        eq(parentStudentLinks.studentId, existing.id), eq(parentStudentLinks.parentId, parentId),
        eq(parentStudentLinks.status, 'active')));
      check(record.termsVersion === fixture && record.courseId === 4 && record.yearLevel === 'year8' &&
        record.tier === 'elite' && record.status === 'active' && record.paymentStatus === 'paid' &&
        record.accessEndsAt?.getTime() > Date.now() && record.parentId === parentId &&
        assigned?.teacherId === allocation.teacherId && link, 'Existing fixture differs or has expired.');
      return `Year 8 Elite test enrolment #${record.id} already active for ${email}.`;
    }

    if (mode === '--preview') {
      return `PREVIEW: would create ${studentName} (${email}) with a Year 8 Elite enrolment and the existing Year 9 test tutor and parent. No changes made.`;
    }

    const now = new Date();
    const expires = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
    const [{ id: studentId }] = await tx.insert(users).values({
      name: studentName, email, role: 'student', accountStatus: 'active',
    }).$returningId();
    const [{ id: enrollmentId }] = await tx.insert(enrollments).values({
      studentId, parentId, courseId: 4, yearLevel: 'year8', studentName,
      tier: 'elite', status: 'active', paymentStatus: 'paid', agreedTotalCents: 0,
      termsVersion: fixture, acceptedAt: now, activatedAt: now, accessEndsAt: expires,
    }).$returningId();
    await tx.insert(eliteAllocations).values({
      enrollmentId, teacherId: allocation.teacherId, timezone: allocation.timezone,
      weekStart: allocation.weekStart, slotsJson: '[]', parentName: allocation.parentName,
      parentConfirmedAt: now, tutorCommitmentAt: now,
    });
    await tx.insert(parentStudentLinks).values({
      parentId, studentId, status: 'active', verifiedAt: now,
    });
    return `Created Year 8 Elite test enrolment #${enrollmentId} for ${email} (student ID ${studentId}).`;
  });
  console.log(message);
  console.log('No payment, teaching sessions or sign-in emails were created.');
}

run().then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  process.exit(1);
});
