import React, { useState } from "react";
import { useSearch } from "wouter";
import { trpc } from "../lib/trpc";
import { MathText } from "./ProtectedLesson.tsx";

export const showRevisionPilot =
  window.location.hostname === "schrool-platform-staging-3583c1139100.herokuapp.com";

function assignmentPath(enrollmentId: number, coreLessonId: number) {
  return `/student/revision?enrollmentId=${enrollmentId}&coreLessonId=${coreLessonId}`;
}

function completion(completedAt: Date | string | null) {
  return completedAt
    ? `Completed ${new Date(completedAt).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" })}`
    : "Assigned";
}

export function TutorRevision() {
  const roster = trpc.revision.roster.useQuery(undefined, { retry: false });
  const assign = trpc.revision.assign.useMutation({ onSuccess: () => { void roster.refetch(); } });
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <a className="underline" href="/teacher">Back to tutor dashboard</a>
      <h1 className="text-2xl font-semibold">One-off revision</h1>
      {roster.isLoading && <p>Loading students…</p>}
      {roster.error && <p role="alert">Unable to load students.</p>}
      {roster.data?.length === 0 && <p>No eligible students are allocated to you.</p>}
      {assign.error && <p role="alert">{assign.error.message}</p>}
      <ul className="space-y-3">
        {roster.data?.map(row => (
          <li key={`${row.enrollmentId}:${row.route.coreLessonId}`} className="space-y-2 rounded border p-3">
            <h2 className="font-semibold">{row.studentName || `Enrolment ${row.enrollmentId}`}</h2>
            <p>{row.route.coreTitle}</p>
            <p>{row.route.title} · {row.route.reason}</p>
            {row.review && <div className="rounded bg-amber-50 p-3 text-amber-950">
              <p className="font-semibold">Review recommended</p>
              {row.review.firstEasyBelowPass && <p>First Easy submission scored below 8/10.</p>}
              {row.review.repeatedLevels.map(level => (
                <p key={level}>Four or more submitted attempts at the {level} level.</p>
              ))}
            </div>}
            {row.assignmentId ? <>
              <p>{completion(row.completedAt)}</p>
              {!row.completedAt && <label className="block">Student link
                <input className="block w-full rounded border p-2" readOnly
                  onFocus={event => event.currentTarget.select()}
                  value={new URL(assignmentPath(row.enrollmentId, row.route.coreLessonId), window.location.origin).href} />
              </label>}
            </> : <button className="rounded bg-[#1560B0] px-3 py-2 text-white"
              disabled={assign.isPending} onClick={() => assign.mutate({ enrollmentId: row.enrollmentId, coreLessonId: row.route.coreLessonId })}>
              Assign {row.route.title} revision
            </button>}
          </li>
        ))}
      </ul>
    </main>
  );
}

export function ParentRevision() {
  const assignments = trpc.revision.family.useQuery(undefined, { retry: false });
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <a className="underline" href="/parent">Back to parent dashboard</a>
      <h1 className="text-2xl font-semibold">One-off revision</h1>
      {assignments.isLoading && <p>Loading revision records…</p>}
      {assignments.error && <p role="alert">Unable to load revision records.</p>}
      {assignments.data?.length === 0 && <p>No revision has been assigned.</p>}
      <ul className="space-y-3">
        {assignments.data?.map(row => (
          <li key={row.enrollmentId} className="space-y-2 rounded border p-3">
            <h2 className="font-semibold">{row.studentName} · {row.title}</h2>
            <p>{row.reason}</p>
            <p>{completion(row.completedAt)}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}

export function StudentRevision() {
  const search = useSearch();
  const enrollmentId = Number(new URLSearchParams(search).get("enrollmentId"));
  const coreLessonId = Number(new URLSearchParams(search).get("coreLessonId")) || undefined;
  const valid = Number.isSafeInteger(enrollmentId) && enrollmentId > 0;
  const revision = trpc.revision.open.useQuery({ enrollmentId, coreLessonId }, { enabled: valid, retry: false });
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const submit = trpc.revision.submit.useMutation({
    onSuccess: result => {
      if (result.passed) void revision.refetch();
      else setAnswers({});
    },
  });
  const task = revision.data;
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <a className="underline" href="/student">Back to student dashboard</a>
      <h1 className="text-2xl font-semibold">{task?.title ?? "One-off revision"}</h1>
      {!valid || revision.error ? <p role="alert">This assignment is unavailable.</p>
        : revision.isLoading ? <p>Loading revision…</p> : null}
      {task && <p>{task.reason}</p>}
      {task && (task.completedAt || submit.data?.passed ? <>
        <p role="status">Revision completed.</p>
        <a className="underline" href={`/student/lesson?enrollmentId=${enrollmentId}&lessonId=${task.coreLessonId}`}>
          Return to the core lesson
        </a>
      </> :
        <>
          <iframe className="aspect-video w-full rounded" title={`${task.title} explainer`} src={task.video} allowFullScreen />
          <p>Answer at least 8 out of 10 correctly to complete this revision.</p>
          <form className="space-y-5" onSubmit={event => {
            event.preventDefault();
            if (!submit.isPending && task.questions.every(question => answers[question.id] !== undefined)) {
              submit.mutate({ enrollmentId, coreLessonId, answers: task.questions.map(question => answers[question.id]) });
            }
          }}>
            {task.questions.map((question, index) => (
              <fieldset className="space-y-2 rounded border p-3" key={question.id} disabled={submit.isPending}>
                <legend>{index + 1}. <MathText text={question.question} /></legend>
                {question.diagram && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(question.diagram) &&
                  <img src={question.diagram} className="max-h-80 max-w-full" alt={`Diagram for question ${index + 1}`} />}
                {question.options.map((option, optionIndex) => (
                  <label className="block" key={option}>
                    <input type="radio" className="mr-2" name={`question-${question.id}`}
                      checked={answers[question.id] === optionIndex}
                      onChange={() => {
                        if (submit.data || submit.error) submit.reset();
                        setAnswers(current => ({ ...current, [question.id]: optionIndex }));
                      }} />
                    <MathText text={option} />
                  </label>
                ))}
                {question.solutionUrl && <a href={question.solutionUrl} target="_blank"
                  rel="noopener noreferrer" className="inline-block underline">Watch worked solution</a>}
              </fieldset>
            ))}
            {submit.error && <p role="alert">{submit.error.message}</p>}
            {submit.data && !submit.data.passed && <p role="status">Try again to reach 8 out of 10.</p>}
            <button className="rounded bg-[#1560B0] px-3 py-2 text-white disabled:opacity-50"
              disabled={submit.isPending || task.questions.some(question => answers[question.id] === undefined)}>
              {submit.isPending ? "Checking…" : "Submit revision"}
            </button>
          </form>
        </>)}
    </main>
  );
}
