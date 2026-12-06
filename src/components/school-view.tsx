"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  AREA_LABEL,
  askHref,
  daysUntil,
  examQuestion,
  fetchSchool,
  fmtDate,
  isStale,
  relDay,
  taskQuestion,
  type SchoolData,
  type SchoolExam,
  type SchoolTask,
} from "./school-utils";
import { SchoolCalendarSync } from "./school-calendar-sync";

type Filter = "all" | "lehre" | "bm";
type State = SchoolTask["state"];

const FILTER_KEY = "jarvis.schoolFilter";
const ALL_STATES: State[] = ["overdue", "open", "done"];
type Saved = { area: Filter; states: State[]; subject: string | null; important?: boolean };
const DEFAULT: Saved = { area: "all", states: ["overdue", "open"], subject: null, important: false };

function loadSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
    if (v && ["all", "lehre", "bm"].includes(v.area) && Array.isArray(v.states)) {
      return {
        area: v.area,
        states: v.states.filter((x: string) => (ALL_STATES as string[]).includes(x)),
        subject: typeof v.subject === "string" ? v.subject : null,
        important: v.important === true,
      };
    }
  } catch {}
  return DEFAULT;
}

export function SchoolView() {
  const [data, setData] = useState<SchoolData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Saved>(DEFAULT);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetchSchool()
      .then((d) => {
        if (cancelled) return;
        setFilter(loadSaved());
        setData(d);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Error"));
    return () => {
      cancelled = true;
    };
  }, []);

  function update(next: Partial<Saved>) {
    setFilter((f) => {
      const v = { ...f, ...next };
      localStorage.setItem(FILTER_KEY, JSON.stringify(v));
      return v;
    });
  }

  function toggleState(st: State, only: boolean) {
    const has = filter.states.includes(st);
    const states = only ? [st] : has ? filter.states.filter((x) => x !== st) : [...filter.states, st];
    update({ states });
  }

  const inArea = data?.tasks.filter((t) => filter.area === "all" || t.area === filter.area) ?? [];
  const subjects = [...new Set(inArea.map((t) => t.subject).concat(
    (data?.exams ?? []).filter((e) => filter.area === "all" || e.area === filter.area).map((e) => e.subject),
  ))].sort((a, b) => a.localeCompare(b));
  const subject = filter.subject && subjects.includes(filter.subject) ? filter.subject : null;
  const q = query.trim().toLowerCase();
  const tasks = inArea.filter(
    (t) =>
      (!subject || t.subject === subject) &&
      (!filter.important || t.kind === "submission" || t.kind === "exam") &&
      (!q || `${t.title} ${t.id} ${t.subject} ${t.description ?? ""}`.toLowerCase().includes(q)),
  );
  const exams =
    data?.exams.filter(
      (e) => (filter.area === "all" || e.area === filter.area) && (!subject || e.subject === subject),
    ) ?? [];
  const overdue = tasks.filter((t) => t.state === "overdue");
  const open = tasks.filter((t) => t.state === "open");
  const done = tasks.filter((t) => t.state === "done").reverse();
  const upcoming = exams.filter((e) => !e.past);
  const past = exams.filter((e) => e.past).reverse();
  const show = (st: State) => filter.states.includes(st);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-3 sm:p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="glow-text text-xl font-semibold tracking-[0.3em] text-accent">
            JARVIS
          </Link>
          <span className="hud-label">School</span>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
        >
          ← Back to chat
        </Link>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}

      {!data && !error && (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_340px]" aria-busy="true">
          <div className="hud-panel h-72 animate-pulse" />
          <div className="hud-panel h-72 animate-pulse" />
        </div>
      )}

      {data && (
        <>
          <section className="flex flex-wrap items-center gap-2">
            <SourcePill data={data} source="moodle" />
            <SourcePill data={data} source="teams" />
            <SchoolCalendarSync />
            <div role="group" aria-label="Area" className="ml-auto flex overflow-hidden rounded-lg border border-white/10">
              {(["all", "lehre", "bm"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => update({ area: f })}
                  aria-pressed={filter.area === f}
                  className={`px-3 py-1.5 text-sm transition-colors ${
                    filter.area === f ? "bg-accent font-medium text-black" : "text-muted hover:text-foreground"
                  }`}
                >
                  {f === "all" ? "All" : AREA_LABEL[f]}
                </button>
              ))}
            </div>
          </section>

          <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex min-w-0 flex-col gap-4">
              <section className="flex flex-col gap-2">
                <div role="group" aria-label="Show tasks by status" className="grid grid-cols-3 gap-2">
                  <StateToggle label="Overdue" value={overdue.length} tone="red" on={show("overdue")} onToggle={(only) => toggleState("overdue", only)} />
                  <StateToggle label="Open" value={open.length} tone="accent" on={show("open")} onToggle={(only) => toggleState("open", only)} />
                  <StateToggle label="Done" value={done.length} tone="green" on={show("done")} onToggle={(only) => toggleState("done", only)} />
                </div>
                <p className="text-xs text-muted/80">
                  Click to show or hide · double-click to show only that one ·{" "}
                  <button onClick={() => update({ states: ALL_STATES })} className="text-accent hover:underline">
                    show all
                  </button>
                </p>
              </section>

              <section className="flex flex-wrap items-center gap-1.5">
                <Chip on={!subject} onClick={() => update({ subject: null })}>
                  All subjects
                </Chip>
                {subjects.map((s) => (
                  <Chip key={s} on={subject === s} onClick={() => update({ subject: subject === s ? null : s })}>
                    {s}
                  </Chip>
                ))}
                <span className="mx-1 h-4 w-px bg-white/10" aria-hidden />
                <Chip on={filter.important === true} onClick={() => update({ important: !filter.important })}>
                  Only submissions &amp; exams
                </Chip>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search tasks..."
                  aria-label="Search tasks"
                  className="ml-auto w-44 rounded-md border border-white/10 bg-black/30 px-2 py-1 text-sm outline-none focus:border-accent/60"
                />
              </section>

              {inArea.length === 0 ? (
                <section className="hud-panel p-6 text-center text-sm text-muted">
                  No tasks here yet.{" "}
                  <Link href="/connections" className="text-accent hover:underline">
                    Check your connections
                  </Link>
                  .
                </section>
              ) : filter.states.length === 0 ? (
                <section className="hud-panel p-6 text-center text-sm text-muted">
                  Pick at least one status above (Overdue, Open or Done).
                </section>
              ) : (
                <>
                  {show("overdue") && <TaskGroup title="Overdue" tasks={overdue} tone="red" empty="Nothing overdue." />}
                  {show("open") && <TaskGroup title="Open" tasks={open} tone="accent" empty="Nothing open. Nice." />}
                  {show("done") && <TaskGroup title="Done" tasks={done} tone="green" empty="Nothing done yet." />}
                </>
              )}
            </div>

            <aside className="flex min-w-0 flex-col gap-4">
              <section className="hud-panel p-4">
                <h2 className="hud-label mb-3">Upcoming exams</h2>
                {upcoming.length === 0 ? (
                  <p className="text-sm text-muted">No upcoming exams known.</p>
                ) : (
                  <UpcomingExams exams={upcoming} />
                )}
                {past.length > 0 && (
                  <details className="mt-3 text-sm">
                    <summary className="cursor-pointer text-muted hover:text-foreground">
                      {past.length} past {past.length === 1 ? "exam" : "exams"}
                    </summary>
                    <ul className="mt-2 flex flex-col gap-1">
                      {past.map((e) => (
                        <li key={e.key} className="flex justify-between gap-2 text-muted">
                          <span className="truncate">
                            <span className="font-mono text-xs">{e.id}</span> {e.subject}
                          </span>
                          <span className="shrink-0">{fmtDate(e.date)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>

              <History data={data} filter={filter.area} />
            </aside>
          </div>
        </>
      )}
    </div>
  );
}

function SourcePill({ data, source }: { data: SchoolData; source: "moodle" | "teams" }) {
  const s = data.sources[source];
  const name = source === "moodle" ? "Lehre · Moodle" : "BM · Teams";
  if (!s) {
    return (
      <Link
        href="/connections"
        className="rounded-full border border-white/10 px-3 py-1 text-xs text-muted transition-colors hover:border-accent/40 hover:text-accent"
      >
        {name}: not connected →
      </Link>
    );
  }
  const warn = s.lastRunFailed || isStale(s.dataAsOf);
  return (
    <span
      title={s.lastRunStatus ?? undefined}
      className={`rounded-full border px-3 py-1 text-xs ${
        warn ? "border-orange-400/40 text-orange-300" : "border-emerald-400/30 text-emerald-300"
      }`}
    >
      {name}: as of {fmtDate(s.dataAsOf, true)}
      {s.lastRunFailed ? " · last run failed" : isStale(s.dataAsOf) ? " · outdated" : ""}
    </span>
  );
}

const TONE = {
  red: "text-red-300",
  accent: "text-accent",
  green: "text-emerald-300",
  muted: "text-muted",
} as const;

function StateToggle({
  label,
  value,
  tone,
  on,
  onToggle,
}: {
  label: string;
  value: number;
  tone: keyof typeof TONE;
  on: boolean;
  onToggle: (only: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={(e) => onToggle(e.detail === 2)}
      className={`hud-panel px-4 py-3 text-left transition-[opacity,border-color] ${
        on ? "border-accent/50" : "opacity-45 hover:opacity-75"
      }`}
    >
      <div className={`text-2xl font-semibold tabular-nums ${value ? TONE[tone] : TONE.muted}`}>{value}</div>
      <div className="hud-label flex items-center gap-1.5">
        <span className={`size-1.5 rounded-full ${on ? "bg-accent" : "bg-white/20"}`} />
        {label}
      </div>
    </button>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${
        on ? "border-accent bg-accent/15 text-accent" : "border-white/10 text-muted hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function TaskGroup({
  title,
  tasks,
  tone,
  collapsed,
  empty,
}: {
  title: string;
  tasks: SchoolTask[];
  tone: keyof typeof TONE;
  collapsed?: boolean;
  empty?: string;
}) {
  const list =
    tasks.length === 0 ? (
      <p className="px-2 py-3 text-sm text-muted">{empty}</p>
    ) : (
      <ul className="divide-y divide-white/5">
        {tasks.map((t) => (
          <TaskRow key={t.key} task={t} />
        ))}
      </ul>
    );
  const heading = (
    <span className={`hud-label ${TONE[tone]}`}>
      {title} · {tasks.length}
    </span>
  );
  if (collapsed) {
    return (
      <details className="hud-panel p-2 sm:p-3">
        <summary className="cursor-pointer px-2 py-1.5">{heading}</summary>
        {list}
      </details>
    );
  }
  return (
    <section className="hud-panel p-2 sm:p-3">
      <h2 className="px-2 py-1.5">{heading}</h2>
      {list}
    </section>
  );
}

const SHORT: Record<string, string> = {
  Mathematik: "MAT",
  Deutsch: "DEU",
  Französisch: "FRA",
  Englisch: "ENG",
  "Wirtschaft und Recht": "WR",
  "Geschichte und Politik": "GP",
  Naturwissenschaften: "NW",
};

/** "Wirtschaft und Recht" -> "WR"; short names like "FRW" or "M450" stay. */
function shortSubject(subject: string) {
  if (SHORT[subject]) return SHORT[subject];
  if (subject.length <= 4) return subject;
  const words = subject.split(/\s+/).filter((w) => w.length > 3 || /^[A-ZÄÖÜ]/.test(w));
  return words.length > 1 ? words.map((w) => w[0].toUpperCase()).join("") : subject.slice(0, 3).toUpperCase();
}

function SubjectChip({ subject, area, short }: { subject: string; area: "lehre" | "bm"; short?: boolean }) {
  return (
    <span
      title={short ? subject : undefined}
      className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${
        area === "bm" ? "border-violet-400/30 text-violet-300" : "border-accent/30 text-accent"
      }`}
    >
      {short ? shortSubject(subject) : subject}
    </span>
  );
}

function TaskRow({ task: t }: { task: SchoolTask }) {
  const dueTone =
    t.state === "overdue"
      ? "text-red-300"
      : t.state === "open" && t.due && daysUntil(t.due) <= 2
        ? "text-orange-300"
        : "text-muted";
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-2 py-2.5 hover:bg-white/[0.03] [&::-webkit-details-marker]:hidden">
          <SubjectChip subject={t.subject} area={t.area} />
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm ${t.state === "done" ? "text-muted" : ""}`}>{t.title}</span>
            <span className="block font-mono text-[11px] text-muted/80">{t.id}</span>
          </span>
          {t.kind === "submission" && (
            <span className="shrink-0 rounded-md border border-orange-400/40 px-1.5 py-0.5 text-[11px] text-orange-300">
              Submission
            </span>
          )}
          {t.kind === "exam" && (
            <span className="shrink-0 rounded-md border border-red-400/40 px-1.5 py-0.5 text-[11px] text-red-300">
              Exam
            </span>
          )}
          {t.points && <span className="shrink-0 font-mono text-xs text-emerald-300">{t.points}</span>}
          <span className={`shrink-0 text-right text-xs ${dueTone}`}>
            {t.expired ? "past" : t.state === "done" ? "done" : t.due ? relDay(t.due) : "no date"}
          </span>
          <span aria-hidden className="text-muted transition-transform group-open:rotate-90">
            ›
          </span>
        </summary>
        <div className="flex flex-col gap-2 px-2 pt-1 pb-3 text-sm">
          <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
            <Field label="Due" value={t.due ? `${fmtDate(t.due, true)} (${relDay(t.due)})` : "no due date"} />
            {t.kind && (
              <Field
                label="Type"
                value={
                  t.kind === "submission"
                    ? "Submission (must be handed in)"
                    : t.kind === "exam"
                      ? "Exam / test"
                      : "Homework, nothing to hand in" + (t.expired ? " (date passed, not counted as overdue)" : "")
                }
              />
            )}
            {t.statusText && <Field label="Status" value={t.statusText} />}
            {t.effort && <Field label="Effort" value={t.effort} />}
            {t.submission && <Field label="Submission" value={t.submission} />}
            {t.unit && <Field label="Unit" value={t.unit} />}
          </dl>
          {t.description && <p className="whitespace-pre-line text-foreground/90">{t.description}</p>}
          {t.todo && (
            <ol className="list-decimal space-y-1 pl-5 text-foreground/90">
              {t.todo.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          )}
          {t.note && <p className="rounded-md bg-white/[0.03] px-2.5 py-2 text-xs text-muted">{t.note}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href={askHref(taskQuestion(t))}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-black transition-opacity hover:opacity-90"
            >
              Discuss with Jarvis
            </Link>
            {t.link && (
              <a
                href={t.link}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-muted hover:border-accent/40 hover:text-foreground"
              >
                Open ↗
              </a>
            )}
          </div>
        </div>
      </details>
    </li>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="inline text-muted">{label}: </dt>
      <dd className="inline break-words">{value}</dd>
    </div>
  );
}

/** Soonest exams as big cards (max 3, within 3 weeks), everything later as a compact list by month. */
function UpcomingExams({ exams }: { exams: SchoolExam[] }) {
  const dated = exams.filter((e) => e.date);
  let next = dated.filter((e) => daysUntil(e.date!) <= 21).slice(0, 3);
  if (next.length === 0) next = dated.slice(0, 1);
  const [all, setAll] = useState(false);
  const rest = exams.filter((e) => !next.includes(e));
  const LIMIT = 6;
  const shown = all ? rest : rest.slice(0, LIMIT);
  const months = new Map<string, SchoolExam[]>();
  for (const e of shown) {
    const label = e.date
      ? new Date(e.date).toLocaleDateString("en-GB", { month: "long", year: "numeric" })
      : "Date unknown";
    months.set(label, [...(months.get(label) ?? []), e]);
  }
  return (
    <div className="flex flex-col gap-3">
      {next.length > 0 && (
        <ul className="flex flex-col gap-3">
          {next.map((e) => (
            <ExamCard key={e.key} exam={e} />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <div>
          <p className="hud-label mb-1">Later · {rest.length}</p>
          {[...months].map(([label, list]) => (
            <div key={label} className="mt-2">
              <p className="px-1 text-[11px] font-medium text-muted">{label}</p>
              <ul className="mt-1 flex flex-col">
                {list.map((e) => (
                  <ExamRow key={e.key} exam={e} />
                ))}
              </ul>
            </div>
          ))}
          {rest.length > LIMIT && (
            <button onClick={() => setAll((a) => !a)} className="mt-2 px-1 text-xs text-accent hover:underline">
              {all ? "Show less" : `Show all ${rest.length}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function daysTone(n: number | null) {
  return n === null ? "text-muted" : n <= 3 ? "text-red-300" : n <= 14 ? "text-orange-300" : "text-accent";
}

function ExamCard({ exam: e }: { exam: SchoolExam }) {
  const n = e.date ? daysUntil(e.date) : null;
  return (
    <li className="rounded-xl border border-white/10 bg-black/20 p-3">
      <div className="flex items-start gap-3">
        <div className={`w-14 shrink-0 text-center ${daysTone(n)}`}>
          <div className="text-2xl leading-none font-semibold tabular-nums">{n ?? "?"}</div>
          <div className="mt-1 text-[10px] tracking-wider uppercase">{n === 1 ? "day" : "days"}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <SubjectChip subject={e.subject} area={e.area} />
          </div>
          <p className="mt-1 text-sm font-medium">{e.title}</p>
          <p className="text-xs text-muted">{e.date ? `${fmtDate(e.date)} · ${relDay(e.date)}` : "date unknown"}</p>
        </div>
      </div>
      <ExamBody exam={e} clamp />
    </li>
  );
}

function ExamRow({ exam: e }: { exam: SchoolExam }) {
  const n = e.date ? daysUntil(e.date) : null;
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-1 py-1.5 hover:bg-white/[0.03] [&::-webkit-details-marker]:hidden">
          <span className="w-12 shrink-0 font-mono text-[11px] text-muted">
            {e.date ? new Date(e.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "–"}
          </span>
          <SubjectChip subject={e.subject} area={e.area} short />
          <span className="min-w-0 flex-1 truncate text-xs" title={`${e.subject}: ${e.title}`}>
            {e.title}
          </span>
          {n !== null && <span className={`shrink-0 text-[11px] tabular-nums ${daysTone(n)}`}>{n}d</span>}
        </summary>
        <div className="px-1 pb-2">
          <ExamBody exam={e} />
        </div>
      </details>
    </li>
  );
}

function ExamBody({ exam: e, clamp }: { exam: SchoolExam; clamp?: boolean }) {
  const [open, setOpen] = useState(false);
  const text = [e.topics, e.goals, e.info, e.status].filter(Boolean).join(" ");
  const long = clamp && text.length > 180;
  return (
    <>
      {text && (
        <div className={`mt-2 flex flex-col gap-1 text-xs text-foreground/85 ${
            long && !open ? "max-h-[4.5rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_55%,transparent)]" : ""
          }`}>
          {e.topics && <p className="whitespace-pre-line"><span className="text-muted">Topics: </span>{e.topics}</p>}
          {e.goals && <p className="whitespace-pre-line"><span className="text-muted">Learning goals: </span>{e.goals}</p>}
          {e.info && <p className="whitespace-pre-line"><span className="text-muted">Info: </span>{e.info}</p>}
          {e.status && <p className="text-muted">{e.status}</p>}
        </div>
      )}
      {long && (
        <button onClick={() => setOpen((o) => !o)} className="mt-1 text-xs text-accent hover:underline">
          {open ? "Show less" : "Show more"}
        </button>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Link
          href={askHref(examQuestion(e))}
          className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-black transition-opacity hover:opacity-90"
        >
          Prepare with Jarvis
        </Link>
        {e.studySession && (
          <a
            href={e.studySession}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-muted hover:border-accent/40 hover:text-foreground"
          >
            Study session ↗
          </a>
        )}
      </div>
    </>
  );
}

function History({ data, filter }: { data: SchoolData; filter: Filter }) {
  const areas = (["lehre", "bm"] as const).filter((a) => filter === "all" || filter === a);
  const series = areas
    .map((a) => ({ area: a, rows: data.history.filter((h) => h.area === a).slice(-12) }))
    .filter((s) => s.rows.length > 0);
  if (series.length === 0) return null;
  return (
    <section className="hud-panel p-4">
      <h2 className="hud-label mb-3">History</h2>
      <div className="flex flex-col gap-4">
        {series.map(({ area, rows }) => {
          const max = Math.max(...rows.map((r) => r.open + r.done), 1);
          return (
            <div key={area}>
              <p className="mb-2 text-xs text-muted">{AREA_LABEL[area]}</p>
              <div className="flex h-20 items-end gap-1" role="img" aria-label={`Open and done tasks per run, ${AREA_LABEL[area]}`}>
                {rows.map((r) => (
                  <div
                    key={r.date}
                    title={`${fmtDate(r.date, true)}: ${r.open} open, ${r.done} done`}
                    className="flex flex-1 flex-col justify-end overflow-hidden rounded-sm"
                    style={{ height: `${((r.open + r.done) / max) * 100}%` }}
                  >
                    <div className="bg-accent/70" style={{ flexGrow: r.open }} />
                    <div className="bg-emerald-400/70" style={{ flexGrow: r.done }} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-muted">
                <span>{fmtDate(rows[0].date)}</span>
                <span>{fmtDate(rows[rows.length - 1].date)}</span>
              </div>
            </div>
          );
        })}
        <p className="flex gap-3 text-[11px] text-muted">
          <span className="flex items-center gap-1"><i className="size-2 rounded-sm bg-accent/70" /> open</span>
          <span className="flex items-center gap-1"><i className="size-2 rounded-sm bg-emerald-400/70" /> done</span>
        </p>
      </div>
    </section>
  );
}
