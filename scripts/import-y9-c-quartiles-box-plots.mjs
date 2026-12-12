import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const [mode, ...extra] = process.argv.slice(2);
const origin = 'https://schrool-platform-staging-3583c1139100.herokuapp.com';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function requireMatch(ok, message) {
  if (!ok) throw new Error(message);
}

async function run() {
  requireMatch(['--check', '--preview', '--apply'].includes(mode) && !extra.length,
    'Use --check, --preview or --apply.');
  const base = new URL('../server/y9-c-quartiles-box-plots', import.meta.url).href;
  const content = (await readFile(new URL(base + '.json'), 'utf8')).replace(/\r\n/g, '\n');
  const hash = (await readFile(new URL(base + '.sha256'), 'utf8')).trim();
  requireMatch(createHash('sha256').update(content).digest('hex') === hash, 'Package checksum mismatch.');
  const lesson = JSON.parse(content);
  requireMatch(lesson.formatVersion === 1 && lesson.courseTitle === 'Math IV Year 9 C Revision' &&
    lesson.title === 'Quartiles, Box Plots and Spread' && lesson.bunnyLibraryId === 360729 &&
    uuid.test(lesson.bunnyVideoId) && lesson.questions.length === 30, 'Invalid lesson package.');
  const videos = new Set([lesson.bunnyVideoId.toLowerCase()]);
  const questions = lesson.questions.map(({ options, ...q }, i) => {
    requireMatch(q.sourceId === 'Y9C-QB-' + String(i + 1).padStart(2, '0') &&
      q.difficulty === ['easy', 'medium', 'challenging'][Math.floor(i / 10)] &&
      q.orderIndex === (i % 10) + 1 && q.questionText.trim() && ([8, 15, 24].includes(i + 1) ? /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(q.diagram ?? '') : q.diagram === null) &&
      options.length === 5 && new Set(options).size === 5 &&
      options.includes(q.correctAnswer) && uuid.test(q.solutionVideoId),
    'Invalid question ' + (i + 1));
    videos.add(q.solutionVideoId.toLowerCase());
    return { ...q, optionsJson: JSON.stringify(options) };
  });
  requireMatch(videos.size === 31, 'Video IDs must be unique.');
  console.log('Validated 30 questions and 31 unique video IDs.');
  if (mode === '--check') return;

  requireMatch(process.env.APP_BASE_URL?.trim() === origin && process.env.DATABASE_URL &&
    process.env.DATABASE_URL === process.env.JAWSDB_URL, 'Staging configuration check failed.');
  const { and, eq } = await import('drizzle-orm');
  const { courses, lessons, lessonQuestions } = await import('../dist-server/drizzle/schema.js');
  const { getDb } = await import('../dist-server/server/db.js');
  const db = await getDb();
  const result = await db.transaction(async tx => {
    const [core] = await tx.select().from(courses).where(eq(courses.id, 5)).for('update');
    requireMatch(core?.title === 'Math IV Year 9', 'Year 9 core course mismatch.');
    const coreLessons = await tx.select().from(lessons)
      .where(and(eq(lessons.courseId, 5), eq(lessons.orderIndex, 33)));
    requireMatch(coreLessons.length === 1 &&
      coreLessons[0].title === 'Quartiles, Five-Number Summaries and Interquartile Range', 'Core Lesson 33 mismatch.');
    const found = await tx.select().from(courses).where(eq(courses.title, lesson.courseTitle));
    requireMatch(found.length <= 1, 'Duplicate revision courses.');
    let courseId = found[0]?.id;
    if (courseId) {
      const list = await tx.select().from(lessons).where(eq(lessons.courseId, courseId));
      const matches = list.filter(row => row.title === lesson.title || row.orderIndex === 4);
      requireMatch(matches.length <= 1, 'Conflicting revision lessons.');
      if (matches.length) {
        const existing = matches[0];
        requireMatch(existing.title === lesson.title && existing.orderIndex === 4 &&
          existing.bunnyVideoId === lesson.bunnyVideoId && existing.bunnyLibraryId === lesson.bunnyLibraryId,
        'Existing revision lesson differs.');
        const saved = await tx.select().from(lessonQuestions).where(eq(lessonQuestions.lessonId, existing.id));
        requireMatch(saved.length === 30 && questions.every(q => {
          const row = saved.find(candidate => candidate.sourceId === q.sourceId);
          return row && Object.entries(q).every(([key, value]) => row[key] === value);
        }), 'Existing revision questions differ.');
        return 'Already imported and matches exactly. Revision lesson ID ' + existing.id + '.';
      }
    }
    if (mode === '--preview') {
      return 'PREVIEW: would ' + (courseId ? 'reuse' : 'create') +
        ' the separate Year 9 C Revision course and add Quartiles, Box Plots and Spread with 30 questions. Core Lesson 33 ID ' +
        coreLessons[0].id + '. No changes made.';
    }
    if (!courseId) {
      const [course] = await tx.insert(courses).values({ title: lesson.courseTitle }).$returningId();
      courseId = course.id;
    }
    const [{ id: lessonId }] = await tx.insert(lessons).values({
      courseId, title: lesson.title, orderIndex: 4,
      bunnyLibraryId: lesson.bunnyLibraryId, bunnyVideoId: lesson.bunnyVideoId,
    }).$returningId();
    await tx.insert(lessonQuestions).values(questions.map(q => ({ ...q, lessonId })));
    return 'Imported revision content. Course ID ' + courseId + ', revision lesson ID ' + lessonId +
      ', core Lesson 33 ID ' + coreLessons[0].id + '.';
  });
  console.log(result);
}
run().then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  process.exit(1);
});
