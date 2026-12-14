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
  const base = new URL('../server/y8-c-reading-data-displays', import.meta.url).href;
  const content = (await readFile(new URL(base + '.json'), 'utf8')).replace(/\r\n/g, '\n');
  const hash = (await readFile(new URL(base + '.sha256'), 'utf8')).trim();
  requireMatch(createHash('sha256').update(content).digest('hex') === hash, 'Package checksum mismatch.');
  const lesson = JSON.parse(content);
  requireMatch(lesson.formatVersion === 1 && lesson.courseTitle === 'Math III Year 8 C Revision' &&
    lesson.title === 'Reading Data Displays and Spotting Unusual Values' && lesson.bunnyLibraryId === 360729 &&
    uuid.test(lesson.bunnyVideoId) && lesson.questions.length === 30, 'Invalid lesson package.');
  const videos = new Set([lesson.bunnyVideoId.toLowerCase()]);
  const questions = lesson.questions.map(({ options, ...q }, i) => {
    requireMatch(q.sourceId === 'Y8C-RD-' + String(i + 1).padStart(2, '0') &&
      q.difficulty === ['easy', 'medium', 'challenging'][Math.floor(i / 10)] &&
      q.orderIndex === (i % 10) + 1 && q.questionText.trim() && (i < 16 || [21, 26, 27].includes(i) ? /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(q.diagram ?? '') : q.diagram === null) &&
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
    const [core] = await tx.select().from(courses).where(eq(courses.id, 4)).for('update');
    requireMatch(core?.title === 'Math III Year 8', 'Year 8 core course mismatch.');
    const coreLessons = await tx.select().from(lessons)
      .where(and(eq(lessons.courseId, 4), eq(lessons.orderIndex, 13)));
    requireMatch(coreLessons.length === 1 &&
      coreLessons[0].title === 'Outliers and the Shape of Distributions', 'Core Lesson 13 mismatch.');
    const found = await tx.select().from(courses).where(eq(courses.title, lesson.courseTitle));
    requireMatch(found.length <= 1, 'Duplicate revision courses.');
    let courseId = found[0]?.id;
    let orderIndex = 1;
    if (courseId) {
      const list = await tx.select().from(lessons).where(eq(lessons.courseId, courseId));
      orderIndex = Math.max(0, ...list.map(row => row.orderIndex)) + 1;
      const matches = list.filter(row => row.title === lesson.title);
      requireMatch(matches.length <= 1, 'Conflicting revision lessons.');
      if (matches.length) {
        const existing = matches[0];
        requireMatch(existing.title === lesson.title &&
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
      return 'PREVIEW: would add Reading Data Displays and Spotting Unusual Values and 30 questions to the ' + (courseId ? 'existing' : 'new') + ' Year 8 C Revision course. Core Lesson 13 ID ' +
        coreLessons[0].id + '. No changes made.';
    }
    if (!courseId) {
      const [revisionCourse] = await tx.insert(courses).values({ title: lesson.courseTitle }).$returningId();
      courseId = revisionCourse.id;
    }
    const [{ id: lessonId }] = await tx.insert(lessons).values({
      courseId, title: lesson.title, orderIndex,
      bunnyLibraryId: lesson.bunnyLibraryId, bunnyVideoId: lesson.bunnyVideoId,
    }).$returningId();
    await tx.insert(lessonQuestions).values(questions.map(q => ({ ...q, lessonId })));
    return 'Imported revision content. Course ID ' + courseId + ', revision lesson ID ' + lessonId +
      ', core Lesson 13 ID ' + coreLessons[0].id + '.';
  });
  console.log(result);
}
run().then(() => process.exit(0)).catch(error => {
  console.error(error.message);
  process.exit(1);
});
