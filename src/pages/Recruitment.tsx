import { useState, type FormEvent } from "react";
import { trpc } from "../lib/trpc";

const roles = {
  consultant: {
    title: "Education Consultant",
    description: "Help families understand their child’s math diagnostic results and discuss suitable learning options. This is a commission-based independent contractor opportunity.",
    experience: "Experience in sales, teaching or advising families",
    detail: "How would you explain a learning gap to a parent?",
  },
  tutor: {
    title: "Online Math Tutor",
    description: "Teach school math online. Use Schrool’s structured lessons to help students create their own questions, work out the answers and explain their reasoning.",
    experience: "Qualifications and teaching or tutoring experience",
    detail: "Which year levels and math topics do you teach best?",
  },
} as const;
type Role = keyof typeof roles;
const fields = [
  ["name", "Full name", 120],
  ["email", "Email address", 254],
  ["location", "City and time zone", 160],
  ["availability", "Start date and weekly availability in Sydney time", 1000],
] as const;
const labels = {
  new: "New",
  in_review: "In review",
  sending: "Delivery needs checking",
  replied: "Replied",
  closed: "Closed",
};
const button = "rounded bg-blue-800 px-4 py-2 font-semibold text-white disabled:opacity-50";
const input = "mt-1 w-full rounded border border-slate-500 p-2";

export function CareersApplication({ role }: { role: Role }) {
  const apply = trpc.recruitment.submitApplication.useMutation();
  const [id, setId] = useState("");
  const details = roles[role];
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (apply.isPending || apply.isSuccess) return;
    const data = new FormData(event.currentTarget);
    const submissionId = id || crypto.randomUUID();
    setId(submissionId);
    const source = new URLSearchParams(location.search).get("utm_source")?.toLowerCase();
    apply.mutate({
      id: submissionId, role,
      name: String(data.get("name")), email: String(data.get("email")),
      location: String(data.get("location")), availability: String(data.get("availability")),
      experience: String(data.get("experience")), roleDetail: String(data.get("roleDetail")),
      source: source && /^[a-z0-9_-]{1,40}$/.test(source) ? source : undefined,
    });
  }
  return <main className="mx-auto max-w-5xl px-5 py-10">
    <a className="text-xl font-bold text-blue-800" href="/">Sch<span className="text-orange-600">r</span>ool</a>
    <div className="mt-7 grid gap-8 md:grid-cols-2">
      <section>
        <p className="font-semibold text-blue-800">Australia-wide · Remote</p>
        <h1 className="my-3 text-4xl font-bold">{details.title}</h1>
        <p>{details.description}</p>
        <p className="mt-4">Schrool reviews expressions of interest and emails shortlisted applicants about the next step.</p>
      </section>
      <section className="rounded border border-slate-300 p-5">
        <h2 className="mb-4 text-xl font-semibold">Register your interest</h2>
        {apply.isSuccess ? <p role="status">Thank you. Schrool has received your expression of interest and will email shortlisted applicants.</p> :
          <form className="space-y-3" onSubmit={submit}>
            {fields.map(([name, label, maxLength]) => <label key={name} className="block">
              {label}<input className={input} name={name} maxLength={maxLength}
                type={name === "email" ? "email" : "text"} autoComplete={name === "name" || name === "email" ? name : undefined} required />
            </label>)}
            <label className="block">{details.experience}<textarea className={input} name="experience" maxLength={2000} required /></label>
            <label className="block">{details.detail}<textarea className={input} name="roleDetail" maxLength={1200} required /></label>
            <p className="text-sm text-slate-700">Schrool uses these details to review your interest and contact you about this role.</p>
            {apply.isError && <p role="alert">We couldn’t confirm receipt. Your entries are still here. Please try again.</p>}
            <button className={button} disabled={apply.isPending}>{apply.isPending ? "Submitting…" : "Submit expression of interest"}</button>
          </form>}
      </section>
    </div>
  </main>;
}

export function RecruitmentInbox() {
  const [role, setRole] = useState<Role | "">("");
  const [status, setStatus] = useState<keyof typeof labels | "">("");
  const [page, setPage] = useState(0);
  const inbox = trpc.recruitment.list.useQuery({ role: role || undefined, status: status || undefined, page });
  const update = trpc.recruitment.setStatus.useMutation({ onSettled: () => inbox.refetch() });
  const reply = trpc.recruitment.reply.useMutation({ onSettled: () => inbox.refetch() });
  const [selected, setSelected] = useState("");
  const [message, setMessage] = useState("");
  const application = inbox.data?.find(item => item.id === selected);
  const waiting = update.isPending || reply.isPending;
  const canReply = application?.status === "new" || application?.status === "in_review";

  function select(id: string) {
    setSelected(id);
    setMessage("");
    reply.reset();
    update.reset();
  }

  return <section className="space-y-4">
    <h1 className="text-2xl font-bold">Recruitment Inbox</h1>
    <div className="flex flex-wrap gap-3">
      <label>Role <select className={input} value={role}
        onChange={e => { setRole(e.target.value as Role | ""); setPage(0); select(""); }}>
        <option value="">All roles</option>
        {Object.entries(roles).map(([key, info]) => <option key={key} value={key}>{info.title}</option>)}
      </select></label>
      <label>Status <select className={input} value={status}
        onChange={e => { setStatus(e.target.value as keyof typeof labels | ""); setPage(0); select(""); }}>
        <option value="">All statuses</option>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
    </div>
    {inbox.isLoading && <p role="status">Loading expressions of interest…</p>}
    {inbox.isError && <p role="alert">The inbox could not load. <button className="underline" onClick={() => inbox.refetch()}>Try again</button></p>}
    {inbox.data?.length === 0 && <p>No applications on this page.</p>}
    {inbox.data && <ul className="divide-y rounded border border-slate-300">
      {inbox.data.map(item => <li key={item.id}>
        <button className="w-full p-3 text-left hover:bg-blue-50" disabled={waiting}
          aria-pressed={item.id === selected} onClick={() => select(item.id)}>
          <strong>{item.name}</strong> · {roles[item.role as Role]?.title} · {labels[item.status as keyof typeof labels]}
        </button>
      </li>)}
    </ul>}
    <div className="flex gap-3">
      <button className={button} disabled={page === 0 || waiting} onClick={() => { select(""); setPage(page - 1); }}>Previous</button>
      <button className={button} disabled={inbox.data?.length !== 25 || waiting} onClick={() => { select(""); setPage(page + 1); }}>Next</button>
    </div>
    {reply.data?.sent && <p role="status">Reply accepted by the email service.</p>}
    {reply.data?.sent === false && <p role="alert">The email service could not send the reply. Your draft is still here.</p>}
    {reply.error && <p role="alert">{reply.error.message}</p>}
    {update.isError && <p role="alert">The status could not be updated. Try again.</p>}
    {application && <article className="space-y-3 rounded border border-slate-300 p-4">
      <h2 className="text-xl font-semibold">{application.name}</h2>
      <p>{application.email} · {application.location}</p>
      <p>Received {new Date(application.createdAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })} Sydney time</p>
      <p className="whitespace-pre-wrap"><strong>Experience</strong><br />{application.experience}</p>
      <p className="whitespace-pre-wrap"><strong>{roles[application.role as Role]?.detail}</strong><br />{application.roleDetail}</p>
      <p className="whitespace-pre-wrap"><strong>Availability</strong><br />{application.availability}</p>
      {application.replyBody && <p className="whitespace-pre-wrap">
        <strong>{application.repliedAt ? "Reply" : "Reply awaiting delivery check"}</strong>
        {application.repliedAt && <> · Admin #{application.repliedBy} · {new Date(application.repliedAt).toLocaleString("en-AU", { timeZone: "Australia/Sydney" })}</>}
        <br />{application.replyBody}
      </p>}
      {canReply && <form className="space-y-2" onSubmit={e => {
        e.preventDefault();
        if (!waiting && message.trim()) reply.mutate({ id: application.id, message });
      }}>
        <label className="block">Reply to applicant<textarea className={input} value={message}
          onChange={e => setMessage(e.target.value)} required maxLength={4000} disabled={waiting} /></label>
        <button className={button} disabled={waiting || !message.trim()}>Send reply</button>
      </form>}
      {application.status === "new" && <button disabled={waiting} className={button}
        onClick={() => update.mutate({ id: application.id, status: "in_review" })}>Mark in review</button>}
      {(canReply || application.status === "replied") && <button disabled={waiting} className="ml-2 underline"
        onClick={() => update.mutate({ id: application.id, status: "closed" })}>Close application</button>}
    </article>}
  </section>;
}
