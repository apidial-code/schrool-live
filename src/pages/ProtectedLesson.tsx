import { StudentFiveQuestions } from "../components/FiveQuestions.tsx";
import React, { useRef, useState } from "react";
import { useSearch } from "wouter";
import { trpc } from "../lib/trpc";

type Attempt = import("@trpc/server").inferRouterOutputs<import("../../server/routers/index").AppRouter>["lessons"]["getAttempt"];
type Level = "easy" | "medium" | "challenging";
const levels: Level[] = ["easy", "medium", "challenging"];
const names = { easy: "Easy", medium: "Medium", challenging: "Challenging" };
const button = "rounded-lg bg-[#1560B0] px-5 py-3 font-medium text-white disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-slate-800 disabled:cursor-not-allowed disabled:opacity-50";
function readId(search: string, name: string) {
  const values = new URLSearchParams(search).getAll(name);
  if (values.length !== 1 || !/^[1-9][0-9]*$/.test(values[0])) return 0;
  const value = Number(values[0]);
  return Number.isSafeInteger(value) ? value : 0;
}
// Lesson 1 uses simple TeX fractions. Render them as React elements, keeping
// question text escaped and avoiding HTML injection or an external renderer.
export function MathText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  const pattern = /\\{1,2}frac\{([^{}]+)\}\{([^{}]+)\}/g;
  let last = 0, match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    parts.push(text.slice(last, match.index));
    parts.push(<span key={match.index} role="math" aria-label={`${match[1]} over ${match[2]}`}
      className="mx-1 inline-flex flex-col items-center align-middle text-center leading-tight">
      <span aria-hidden="true" className="w-full border-b border-current px-1 pb-0.5">{match[1]}</span>
      <span aria-hidden="true" className="px-1 pt-0.5">{match[2]}</span>
    </span>);
    last = pattern.lastIndex;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
function EquivalentFractionsTeaching() {
  return (
    <section className="mt-6 space-y-5 rounded-xl border border-blue-200 bg-blue-50 p-5 sm:p-6"
      aria-label="Equivalent Fractions written lesson">
      <div>
        <h2 className="text-xl font-semibold text-[#1560B0]">Learning goal</h2>
        <p className="mt-2">Recognise and make equivalent fractions. Explain why different fraction names can describe the same amount of the same-sized whole.</p>
      </div>
      <div>
        <h2 className="text-xl font-semibold text-[#1560B0]">Look</h2>
        <p className="mt-2">These bars represent wholes of the same size. Compare the shaded amounts.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {[2, 4].map(parts => (
            <figure key={parts}>
              <div className="grid h-12 divide-x-2 divide-[#102a78] border-2 border-[#102a78] bg-white"
                style={{ gridTemplateColumns: `repeat(${parts}, minmax(0, 1fr))` }}
                role="img" aria-label={`${parts / 2} of ${parts} equal parts shaded`}>
                {Array.from({ length: parts }, (_, index) => (
                  <span key={index} className={index < parts / 2 ? "bg-[#1560B0]" : undefined} />
                ))}
              </div>
              <figcaption className="mt-2 text-center">
                <MathText text={String.raw`\\frac{${parts / 2}}{${parts}} shaded`} />
              </figcaption>
            </figure>
          ))}
        </div>
        <p className="mt-3">What changed about the number and size of the parts? What stayed the same about the shaded amount?</p>
      </div>
      <div className="space-y-3">
        <h2 className="text-xl font-semibold text-[#1560B0]">Learn</h2>
        <p><strong>Equivalent fractions</strong> name the same amount of a whole. Dividing each half into two equal pieces gives four equal parts, with two shaded.</p>
        <p><MathText text={String.raw`\\frac{1}{2} = \\frac{2}{4}`} /></p>
        <p>Multiply the numerator and denominator by the <strong>same non-zero number</strong> to make an equivalent fraction.</p>
        <p><MathText text={String.raw`\\frac{1}{3} = \\frac{1 × 2}{3 × 2} = \\frac{2}{6}`} /></p>
        <p>You can also divide both numbers by the same common factor.</p>
        <p><MathText text={String.raw`\\frac{2}{4} = \\frac{2 ÷ 2}{4 ÷ 2} = \\frac{1}{2}`} /></p>
        <p>The number of pieces changes, but the amount represented stays the same. When comparing pictures, check that the wholes have the same size.</p>
      </div>
    </section>
  );
}
function Video({ url, title }: { url: string; title: string }) {
  return <div className="relative mt-5 aspect-video overflow-hidden rounded-lg bg-black">
    <iframe src={url} title={title} className="absolute inset-0 h-full w-full border-0"
      loading="lazy" allow="accelerometer; gyroscope; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
  </div>;
}
function message(error: any) {
  return error?.data?.code === "UNAUTHORIZED" ? "Please sign in to continue."
    : error?.data?.code === "FORBIDDEN" ? "Course access or this difficulty is currently locked."
    : error?.message || "Unable to complete this action. Please try again.";
}
function Exercises({ enrollmentId, lessonId, lessonTitle }: {
  enrollmentId: number;
  lessonId: number;
  lessonTitle: string;
}) {
  const input = { enrollmentId, lessonId };
  const utils = trpc.useUtils();
  const summary = trpc.lessons.getExercises.useQuery(input, {
    retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: "always",
  });
  const [token, setToken] = useState("");
  const [number, setNumber] = useState(0);
  const [solution, setSolution] = useState<{ sourceId: string; url: string } | null>(null);
  const [actionError, setActionError] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const attemptInput = { ...input, attemptToken: token };
  const attempt = trpc.lessons.getAttempt.useQuery(attemptInput, {
    enabled: !!token, retry: false, staleTime: 0, gcTime: 0,
    refetchOnWindowFocus: "always",
  });
  const start = trpc.lessons.startAttempt.useMutation();
  const save = trpc.lessons.saveAnswer.useMutation();
  const view = trpc.lessons.viewSolution.useMutation();
  const submit = trpc.lessons.submitAttempt.useMutation();
  async function remember(data: Attempt) {
    // A focus/reconnect read started before a save must not replace its result.
    await utils.lessons.getAttempt.cancel({ ...input, attemptToken: data.attemptToken });
    utils.lessons.getAttempt.setData({ ...input, attemptToken: data.attemptToken }, data);
    setToken(data.attemptToken);
  }
  async function act(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setActionError(null);
    try { await action(); }
    catch (error) { setSolution(null); setActionError(error); }
    finally { locked.current = false; setBusy(false); }
  }
  async function openLevel(level: Level) {
    await act(async () => {
      const data = await start.mutateAsync({ ...input, difficulty: level });
      setSolution(null);
      const unanswered = data.questions.findIndex(q => data.answers[q.sourceId] === undefined);
      setNumber(unanswered < 0 ? 0 : unanswered);
      await remember(data);
      await summary.refetch();
    });
  }
  if (summary.isLoading || !summary.data && summary.isFetching) return <p className="mt-6" role="status">Checking exercises and saved progress…</p>;
  if (summary.error) return <div className="mt-6" role="alert"><p>{message(summary.error)}</p>
    {summary.error.data?.code === "UNAUTHORIZED" ? <a className="underline" href="/login">Go to sign in</a>
      : <button className={`${secondary} mt-3`} onClick={() => summary.refetch()}>Try again</button>}</div>;
  if (!summary.data?.available) return <p className="mt-6">Exercises have not been added to this lesson yet.</p>;
  const data: Attempt | undefined = attempt.data;
  const question = data?.questions[number];
  const answered = data ? data.questions.filter(q => data.answers[q.sourceId] !== undefined).length : 0;
  const submitted = data?.status === "submitted";
  const denied = ["FORBIDDEN", "UNAUTHORIZED"].includes(actionError?.data?.code);
  const justCompleted = submitted && data.difficulty === "challenging" && (data.validScore ?? 0) >= 8;
  const completion = summary.data.completed && <div className="mb-6 rounded-lg border border-green-200 bg-green-50 p-5">
      <h2 className="text-xl font-semibold">{lessonTitle} {summary.data.tutorGuided?"exercise passes complete":"complete"}</h2>
      {summary.data.nextLesson ? (
        <a className={`${button} mt-3 inline-block`}
          href={`/student/lesson?enrollmentId=${enrollmentId}&lessonId=${summary.data.nextLesson.id}`}>
          Continue to {summary.data.nextLesson.title || "the next lesson"}
        </a>
      ) : summary.data.tutorGuided ? (
        <p className="mt-2">Your tutor will guide you to your next lesson.</p>
      ) : summary.data.standard && (
        <p className="mt-2">You have reached the last lesson currently available in this course.</p>
      )}
    </div>;
  return <section className="mt-8 border-t border-slate-200 pt-6" aria-label={`${lessonTitle} exercises`}>
    {!justCompleted && completion}
    <h2 className="text-xl font-semibold">{lessonTitle} exercises</h2>
    <p className="mt-2 text-slate-600">Answer all 10 questions, then submit. A valid score of 8/10 unlocks the next difficulty.</p>
    <p className="mt-2 text-sm text-slate-600">Opening a solution before submission excludes that question from your valid score for this attempt. Answers are saved after each selection.</p>
    <div className="mt-5 grid gap-3 sm:grid-cols-3">
      {levels.map(level => {
        const progress = summary.data!.levels[level];
        const active = summary.data!.active.some((a: { difficulty: string }) => a.difficulty === level);
        return <div key={level} className="rounded-lg border border-slate-200 p-4">
          <h3 className="font-semibold">{names[level]}</h3>
          <p className="my-2 text-sm">Best valid score: {progress.bestScore}/10 · Attempts: {progress.attempts}</p>
          <button className={button} disabled={busy || !progress.unlocked} onClick={() => openLevel(level)}>
            {!progress.unlocked ? "Locked" : active ? "Resume" : "Start"}
          </button>
        </div>;
      })}
    </div>
    {actionError && <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4">
      <p>{message(actionError)}</p>
      {denied && <a className="mt-2 inline-block underline" href={actionError.data?.code === "UNAUTHORIZED" ? "/login" : "/student"}>
        {actionError.data?.code === "UNAUTHORIZED" ? "Go to sign in" : "Back to my enrolments"}</a>}
      {!denied && <p className="mt-1 text-sm">The last action could not be confirmed. Resume the difficulty to reload its saved state before continuing.</p>}
    </div>}
    <p className="mt-3 h-6" role="status" aria-live="polite">{busy ? "Saving…" : ""}</p>
    {token && !denied && <div className="mt-6">
      {attempt.isLoading || !attempt.data && attempt.isFetching ? <p role="status">Loading saved attempt…</p>
        : attempt.error ? <div role="alert"><p>{message(attempt.error)}</p>
          {attempt.error.data?.code === "UNAUTHORIZED" ? <a href="/login" className="underline">Go to sign in</a>
            : <button className={secondary} onClick={() => attempt.refetch()}>Reload attempt</button>}</div>
        : data && question && <>
          {submitted && <div role="status" className="mb-5 rounded-lg border border-blue-200 bg-blue-50 p-5">
            <h3 className="text-lg font-semibold">{names[data.difficulty as Level]} result</h3>
            <p className="mt-2">Correct answers: {data.rawScore}/10</p>
            <p className="font-semibold">Valid score: {data.validScore}/10</p>
            <p className="mt-2">{(data.validScore ?? 0) >= 8 ? "Passed. Your progress has been saved." : "Keep practising. You need a valid score of 8/10 to pass."}</p>
            <p className="mt-2 text-sm">Use Start above for a new attempt. You can review these questions and their solutions below.</p>
          </div>}
          {justCompleted && completion}
          <div className="flex flex-wrap gap-2" aria-label="Question navigation">
            {data.questions.map((q, i) => <button key={q.sourceId} disabled={busy}
              aria-label={`Question ${i + 1}${data.answers[q.sourceId] !== undefined ? ", answered" : ""}`}
              aria-current={i === number ? "step" : undefined}
              className={`h-10 w-10 rounded border ${i === number ? "border-[#1560B0] bg-[#1560B0] text-white" : data.answers[q.sourceId] !== undefined ? "border-blue-300 bg-blue-50" : "border-slate-300"}`}
              onClick={() => { setNumber(i); setSolution(null); }}>{i + 1}</button>)}
          </div>
          <div className="mt-5 rounded-xl border border-slate-200 p-5 sm:p-6">
            <p className="text-sm text-slate-600">{names[data.difficulty as Level]} · Question {number + 1} of 10 · {answered}/10 answered</p>
            <h3 className="mt-5 text-xl leading-loose"><MathText text={question.questionText} /></h3>
            {question.diagram && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(question.diagram) &&
              <img className="my-5 max-h-80 max-w-full object-contain" src={question.diagram} alt={`Diagram for question ${number + 1}`} />}
            <fieldset disabled={busy || submitted || !!actionError} className="mt-5 grid gap-3">
              <legend className="sr-only">Select your answer</legend>
              {question.options.map((option, i) => <label key={`${question.sourceId}:${i}`}
                className={`flex cursor-pointer items-center gap-4 rounded-lg border p-4 text-xl ${data.answers[question.sourceId] === i ? "border-[#1560B0] bg-blue-50" : "border-slate-200"}`}>
                <input type="radio" name={`${token}:${question.sourceId}`} checked={data.answers[question.sourceId] === i}
                  onChange={() => act(async () => { const updated = await save.mutateAsync({ ...attemptInput, sourceId: question.sourceId, optionIndex: i }); await remember(updated); })} />
                <span className="text-sm text-slate-500">{String.fromCharCode(65 + i)}.</span>
                <span><MathText text={option} /></span>
              </label>)}
            </fieldset>
            <p className="mt-3 min-h-5 text-sm text-slate-600" role="status" aria-live="polite">
              {data.answers[question.sourceId] !== undefined && !busy && !actionError
                ? submitted ? "Submitted answer" : "Answer saved"
                : ""}
            </p>
            {data.solutionViewed.includes(question.sourceId) && <p className="mt-3 text-sm text-amber-800">Solution opened before submission. This question does not count towards this attempt’s valid score.</p>}
            <button className={`${secondary} mt-5`} disabled={busy || !question.hasSolution || !!actionError}
              onClick={() => act(async () => { const response = await view.mutateAsync({ ...attemptInput, sourceId: question.sourceId }); await remember(response.attempt); setSolution({ sourceId: response.sourceId, url: response.url }); })}>
              {question.hasSolution ? "Watch worked solution" : "Solution video not available yet"}
            </button>
            {solution?.sourceId === question.sourceId && <div>
              <button className="mt-4 text-sm underline" onClick={() => setSolution(null)}>Close solution</button>
              <Video url={solution.url} title={`Worked solution for question ${number + 1}`} />
            </div>}
            <div className="mt-6 flex justify-between gap-3">
              <button className={secondary} disabled={busy || number === 0} onClick={() => { setNumber(n => n - 1); setSolution(null); }}>Previous</button>
              <button className={secondary} disabled={busy || number === 9} onClick={() => { setNumber(n => n + 1); setSolution(null); }}>Next</button>
            </div>
          </div>
          {!submitted && <div className="mt-5">
            <button className={button} disabled={busy || answered !== 10 || !!actionError}
              onClick={() => act(async () => { const result = await submit.mutateAsync(attemptInput); setSolution(null); await remember(result); await Promise.all([summary.refetch(), utils.fiveQuestions.submissionWindow.invalidate(input)]); })}>
              Submit all 10 answers
            </button>
            <p className="mt-2 text-sm text-slate-600">{answered === 10 ? "All answers saved. Ready to submit." : `Answer the remaining ${10 - answered} questions before submitting.`}</p>
          </div>}
        </>}
    </div>}
    {!!summary.data.history.length && <div className="mt-8">
      <h3 className="font-semibold">Recent attempts</h3>
      <ul className="mt-3 space-y-2">{summary.data.history.map((item: { attemptToken: string; difficulty: string; validScore: number | null }) =>
        <li key={item.attemptToken} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3">
          <span>{names[item.difficulty as Level]} · Valid score {item.validScore}/10</span>
          <button className={secondary} disabled={busy} onClick={() => { setToken(item.attemptToken); setNumber(0); setSolution(null); setActionError(null); }}>Review</button>
        </li>)}</ul>
    </div>}
    {summary.data.tutorGuided && <StudentFiveQuestions input={input}/>}
  </section>;
}
export default function ProtectedLesson() {
  // Query-string-only navigation must update the lesson immediately. Pin the
  // entire lesson subtree to its identity, including outstanding async work.
  const search = useSearch();
  const enrollmentId = readId(search, "enrollmentId"), lessonId = readId(search, "lessonId");
  return <LessonPage key={`${enrollmentId}:${lessonId}`} enrollmentId={enrollmentId} lessonId={lessonId} />;
}
type GuidedTask = NonNullable<
  import("@trpc/server").inferRouterOutputs<import("../../server/routers/index").AppRouter>["lessons"]["getById"]["practice"]
>[number];

function GuidedPractice({ tasks }: { tasks: GuidedTask[] }) {
  const [openTask, setOpenTask] = useState<string | null>(null);
  return <section className="mt-8 space-y-5">
    <h2 className="text-xl font-semibold">Guided practice</h2>
    <p>For each question, open the matching worked-solution video. Follow the steps and make the construction on paper alongside the video. Pause or replay whenever you need more time. When you finish, compare your steps and final drawing with the worked solution.</p>
    {(Object.keys(names) as Level[]).map(level => <section key={level} className="space-y-3">
      <h3 className="font-semibold">{names[level]}</h3>
      {tasks.filter(task => task.difficulty === level).map(task => {
        const expanded = openTask === task.sourceId;
        return <div key={task.sourceId} className="rounded-lg border border-slate-200 p-4">
          <p>{task.orderIndex}. {task.questionText}</p>
          <button type="button" className="mt-2 text-[#1560B0] underline" aria-expanded={expanded}
            onClick={() => setOpenTask(expanded ? null : task.sourceId)}>
            {expanded ? "Hide worked solution" : "Watch worked solution"}
          </button>
          {expanded && <Video url={task.solutionUrl} title={`${names[level]} question ${task.orderIndex} worked solution`} />}
        </div>;
      })}
    </section>)}
  </section>;
}

function LessonPage({ enrollmentId, lessonId }: { enrollmentId: number; lessonId: number }) {
  const valid = enrollmentId > 0 && lessonId > 0;
  const revisionTitle = new Map([
    [57, "Comparing Unit Prices"],
    [59, "Reading Distance–Time Graphs"],
    [60, "Right Triangles and Their Sides"],
    [65, "Populations and Samples"],
    [66, "Reading Data Displays and Spotting Unusual Values"],
    [69, "Radius, Diameter and Circumference"],
    [73, "Parallel Lines and Transversals"],
    [82, "From Words to a Simple Equation"],
    [88, "Powers of Ten and Scientific Notation"],
    [90, "Significant Figures"],
    [91, "Measurement Error"],
    [92, "Algebraic Fractions and Clearing Denominators"],
    [97, "Midpoint on the Cartesian Plane"],
    [100, "Gradient, Intercepts and Special Lines"],
    [105, "Similar Figures and Scale Drawings"],
    [106, "Right-Angled Trig Foundations"],
    [110, "Faces, Nets and Hidden Joins"],
    [113, "Volume of Composite Solids"],
    [114, "Financial Maths Applications"],
    [118, "Quartiles, Box Plots and Spread"],
    [122, "Probability Trees, Replacement and Simulations"],
  ]).get(lessonId);
  const revision = trpc.revision.availability.useQuery({ enrollmentId, coreLessonId: lessonId }, {
    enabled: valid && !!revisionTitle &&
      window.location.hostname === "schrool-platform-staging-3583c1139100.herokuapp.com",
    retry: false,
  });
  const lesson = trpc.lessons.getById.useQuery({ enrollmentId, lessonId }, {
    enabled: valid, retry: false, staleTime: 0, gcTime: 0,
    refetchOnMount: "always", refetchOnWindowFocus: "always",
  });
  const videoId = lesson.data?.bunnyVideoId;
  const lessonTitle = lesson.data?.title || "Lesson";
  const titleKey = lessonTitle.trim().replace(/\?$/, "").toLowerCase();
  const isFractionIntro = titleKey === "what is a fraction";
  const isEquivalentFractions = titleKey === "equivalent fractions";
  const hasFractionLayout = isFractionIntro || isEquivalentFractions;
  const displayTitle = isFractionIntro ? "What is a Fraction?" : lessonTitle;
  return <main className={`min-h-screen p-4 text-slate-900 sm:p-6 ${hasFractionLayout ? "bg-gradient-to-br from-[#1560B0] to-[#102a78]" : "bg-slate-50"}`}>
    <div className="mx-auto max-w-4xl">
      <a href="/student" className={`underline ${hasFractionLayout ? "text-white" : "text-[#1560B0]"}`}>Back to my enrolments</a>
      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
        {!valid ? <h1 className="text-xl font-semibold">Invalid lesson link</h1>
          : lesson.isLoading || !lesson.data && lesson.isFetching ? <p role="status">Checking lesson access…</p>
          : lesson.error ? <div role="alert"><h1 className="text-xl font-semibold">Lesson unavailable</h1>
            <p className="mt-3">{message(lesson.error)}</p>
            {lesson.error.data?.code === "UNAUTHORIZED" ? <a href="/login" className="mt-4 inline-block underline">Go to sign in</a>
              : <button onClick={() => lesson.refetch()} className="mt-4 underline">Try again</button>}</div>
          : lesson.data ? <>
            {hasFractionLayout ? (
              <header className="rounded-xl bg-gradient-to-br from-[#1560B0] to-[#102a78] px-5 py-8 text-center text-white sm:px-8 sm:py-10">
                <h1 className="text-3xl font-bold sm:text-4xl">{displayTitle}</h1>
                <p className="mx-auto mt-3 max-w-lg text-blue-50">
                  {isFractionIntro ? "Understand fractions and learn to convert between mixed numbers and improper fractions."
                    : "Recognise and make equivalent fractions."}
                </p>
                <a href="#lesson-exercises"
                  className="mt-5 inline-block rounded-lg bg-white px-5 py-3 font-semibold text-[#102a78] hover:bg-blue-50">
                  Go to exercises
                </a>
              </header>
            ) : <h1 className="text-2xl font-bold text-[#1560B0]">{lessonTitle}</h1>}
            {revision.data && <p><a className="underline"
              href={`/student/revision?enrollmentId=${enrollmentId}&coreLessonId=${lessonId}`}>
              Open assigned {revisionTitle} revision</a></p>}
            {lesson.data.navigationNextLesson && (
              <a className="mt-4 inline-block font-semibold text-[#1560B0] underline"
                href={`/student/lesson?enrollmentId=${enrollmentId}&lessonId=${lesson.data.navigationNextLesson.id}`}>
                Next lesson: {lesson.data.navigationNextLesson.title || "Continue"}
              </a>
            )}
            {isEquivalentFractions && <EquivalentFractionsTeaching />}
            {lesson.data.bunnyLibraryId && lesson.data.bunnyLibraryId > 0 && videoId && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(videoId)
              ? <Video url={`https://iframe.mediadelivery.net/embed/${lesson.data.bunnyLibraryId}/${videoId}?autoplay=false&loop=false&muted=false&preload=false&responsive=true`} title={lesson.data.title || "Lesson video"} />
              : <p className="mt-4">Video unavailable for this lesson.</p>}
            <div id="lesson-exercises" tabIndex={-1}>
              {lesson.data.practice
                ? <>
                  <GuidedPractice tasks={lesson.data.practice} />
                  {lesson.data.tutorGuided && <p className="mt-4">{lesson.data.guidedConstructionComplete
                    ? "Your guided construction practice is complete."
                    : "Your tutor will verify your practice with a fresh construction and record both teaching sessions."}</p>}
                </>
                : <Exercises key={`${enrollmentId}:${lessonId}`} enrollmentId={enrollmentId} lessonId={lessonId} lessonTitle={lessonTitle} />}
            </div>
          </> : <p>Lesson unavailable.</p>}
      </section>
    </div>
  </main>;
}
