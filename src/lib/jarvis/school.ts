import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// School data sent by the Claude scheduled tasks ("agent-data" JSON):
//   moodle -> Lehre (apprenticeship modules, e.g. M450, incl. GitHub Classroom points)
//   teams  -> BM (Berufsmaturität: Teams assignments + OneNote exams/learning goals)

export const SOURCES = ["moodle", "teams"] as const;
export type Source = (typeof SOURCES)[number];
export type Area = "lehre" | "bm";
export const AREA: Record<Source, Area> = { moodle: "lehre", teams: "bm" };

type GitHub = { punkte?: number; max?: number; exakt?: string | null; url?: string } | null;
export type RawTask = {
  id: string;
  title: string;
  due: string | null;
  fach?: string; // Teams: subject
  modul?: string; // Moodle: module, optional
  moodle?: string;
  status?: string; // Teams: status text
  abgabe?: string;
  aufwand?: string;
  lu?: string;
  todo?: string[];
  hinweis?: string;
  beschreibung?: string;
  submitted?: boolean;
  punkte?: string | null; // Teams: e.g. "8/10"
  link?: string | null;
  github?: GitHub;
  typ?: string;
  art?: string; // Teams: "abgabe" | "pruefung" | "hausaufgabe"
  abgabeort?: string | null; // Teams: where to hand it in, e.g. a channel folder
};
type RawExam = {
  id: string;
  title: string;
  date: string | null;
  fach?: string;
  modul?: string;
  lernziele?: string;
  stoff?: string;
  status?: string;
  info?: string;
  quelle?: string;
  lernsession?: string | null;
};
type RawHistory = { datum: string; offen?: number; erledigt?: number };
type AgentData = {
  run?: string;
  status?: string;
  ok?: boolean;
  fazit?: string;
  modul?: string;
  aufgaben?: RawTask[];
  pruefungen?: RawExam[];
  verlauf?: RawHistory[];
};

type Snapshot = {
  source: Source;
  run_at: string | null;
  status: string | null;
  received_at: string;
  data: AgentData;
};

export type TaskState = "done" | "overdue" | "open";
/** submission = must hand something in, exam = test/exam, homework = nothing to hand in (e.g. learn vocabulary). */
export type TaskKind = "submission" | "exam" | "homework";

export type SchoolTask = {
  key: string;
  id: string;
  title: string;
  source: Source;
  area: Area;
  subject: string;
  state: TaskState;
  kind?: TaskKind;
  /** Homework without submission whose date has passed: not "overdue", just over. */
  expired?: boolean;
  due: string | null;
  statusText?: string;
  effort?: string;
  submission?: string;
  unit?: string;
  note?: string;
  description?: string;
  todo?: string[];
  points?: string;
  link?: string;
};

export type SchoolExam = {
  key: string;
  id: string;
  title: string;
  source: Source;
  area: Area;
  subject: string;
  date: string | null;
  past: boolean;
  goals?: string;
  topics?: string;
  status?: string;
  info?: string;
  origin?: string;
  studySession?: string;
};

export type SourceStatus = {
  source: Source;
  area: Area;
  dataAsOf: string | null;
  receivedAt: string;
  lastRunStatus: string | null;
  lastRunFailed: boolean;
  summary: string | null;
};

export type SchoolData = {
  sources: Record<Source, SourceStatus | null>;
  tasks: SchoolTask[];
  exams: SchoolExam[];
  history: { area: Area; date: string; open: number; done: number }[];
};

const FAILED = /abgelaufen|abgebrochen|fehler|error|failed|nicht erreichbar/i;

/**
 * Latest snapshot per source. The newest one gives the run status; the content comes from the
 * newest snapshot that is not marked as failed ("ok": false), so an aborted run never wipes the data.
 */
async function loadSnapshots(supabase: SupabaseClient, userId?: string) {
  const result: Record<Source, { latest: Snapshot; content: Snapshot } | null> = { moodle: null, teams: null };
  await Promise.all(
    SOURCES.map(async (source) => {
      const { data } = await supabase
        .from("moodle_snapshots")
        .select("source, run_at, status, received_at, data")
        .eq("source", source)
        .match(userId ? { user_id: userId } : {})
        .order("received_at", { ascending: false })
        .limit(5);
      const rows = (data ?? []) as Snapshot[];
      if (!rows.length) return;
      result[source] = { latest: rows[0], content: rows.find((r) => r.data?.ok !== false) ?? rows[0] };
    }),
  );
  return result;
}

/**
 * Kind of a Teams task. The agent sets "art"; for older data it is guessed from the text:
 * anything that has to be uploaded/handed in is a submission, tests are exams, the rest is homework.
 */
function kindOf(source: Source, t: RawTask): TaskKind | undefined {
  const art = (t.art ?? "").toLowerCase();
  if (art.startsWith("abgabe")) return "submission";
  if (art.startsWith("pr")) return "exam";
  if (art.startsWith("haus")) return "homework";
  if (source !== "teams") return undefined;
  if (/prüfung|pruefung|\btest\b|examen|exam\b/i.test(t.title)) return "exam";
  const text = `${t.title} ${t.beschreibung ?? ""} ${t.hinweis ?? ""} ${t.abgabeort ?? ""}`;
  if (/hochladen|abgeben|abgabe|einreichen|upload|submit|hand in/i.test(text)) return "submission";
  return "homework";
}

/** done = submitted, marked done/returned, or full points on GitHub. */
export function taskState(t: RawTask, now = new Date()): TaskState {
  const gh = t.github;
  const done =
    t.submitted === true ||
    /^erledigt/i.test(t.moodle ?? "") ||
    /^(abgegeben|zurückgegeben|erledigt|bewertet|turned in|returned|completed)/i.test(t.status ?? "") ||
    (gh != null && typeof gh.punkte === "number" && typeof gh.max === "number" && gh.punkte >= gh.max);
  if (done) return "done";
  if (t.due && new Date(t.due) < now) return "overdue";
  return "open";
}

function points(t: RawTask) {
  const gh = t.github;
  if (gh && typeof gh.punkte === "number") return `${gh.punkte}/${gh.max}`;
  return t.punkte ?? undefined;
}

function subjectOf(source: Source, item: { fach?: string; modul?: string }, data: AgentData) {
  return item.fach || item.modul || data.modul || (source === "moodle" ? guessModule(data) : "BM");
}

/** Moodle data has no module name yet: take it from GitHub Classroom repos like "m450-...". */
function guessModule(data: AgentData) {
  for (const t of data.aufgaben ?? []) {
    const m = t.github?.url?.match(/\/m(\d{3})-/i);
    if (m) return `M${m[1]}`;
  }
  return "Moodle";
}

function normalize(snaps: Awaited<ReturnType<typeof loadSnapshots>>, now = new Date()): SchoolData {
  const data: SchoolData = { sources: { moodle: null, teams: null }, tasks: [], exams: [], history: [] };
  for (const source of SOURCES) {
    const s = snaps[source];
    if (!s) continue;
    const area = AREA[source];
    const d = s.content.data ?? {};
    const lastRunStatus = s.latest.status ?? s.latest.data?.status ?? null;
    data.sources[source] = {
      source,
      area,
      dataAsOf: s.content.run_at ?? d.run ?? null,
      receivedAt: s.latest.received_at,
      lastRunStatus,
      lastRunFailed: s.latest.data?.ok === false || FAILED.test(lastRunStatus ?? ""),
      summary: s.latest.data?.fazit ?? d.fazit ?? null,
    };
    for (const t of d.aufgaben ?? []) {
      if (!t?.id || !t.title) continue;
      const kind = kindOf(source, t);
      let state = taskState(t, now);
      const expired = kind === "homework" && state === "overdue";
      if (expired) state = "done";
      data.tasks.push({
        key: `${source}:${t.id}`,
        id: t.id,
        title: t.title,
        source,
        area,
        subject: subjectOf(source, t, d),
        state,
        kind,
        expired: expired || undefined,
        due: t.due ?? null,
        statusText: t.status ?? t.moodle,
        effort: t.aufwand,
        submission: t.abgabe ?? t.abgabeort ?? undefined,
        unit: t.lu,
        note: t.hinweis || undefined,
        description: t.beschreibung || undefined,
        todo: t.todo?.length ? t.todo : undefined,
        points: points(t),
        link: t.github?.url ?? t.link ?? undefined,
      });
    }
    for (const e of d.pruefungen ?? []) {
      if (!e?.id) continue;
      data.exams.push({
        key: `${source}:${e.id}`,
        id: e.id,
        title: e.title || e.id,
        source,
        area,
        subject: subjectOf(source, e, d),
        date: e.date ?? null,
        past: e.date ? endOfDay(e.date) < now : false,
        goals: e.lernziele || undefined,
        topics: e.stoff || undefined,
        status: e.status || undefined,
        info: e.info || undefined,
        origin: e.quelle || undefined,
        studySession: e.lernsession || undefined,
      });
    }
    for (const h of d.verlauf ?? []) {
      if (h?.datum) data.history.push({ area, date: h.datum, open: h.offen ?? 0, done: h.erledigt ?? 0 });
    }
  }
  data.tasks.sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"));
  data.exams.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));
  data.history.sort((a, b) => a.date.localeCompare(b.date));
  return data;
}

function endOfDay(date: string) {
  const d = new Date(date);
  // A plain date ("2027-01-19") counts until the end of that day.
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) d.setHours(23, 59, 59, 999);
  return d;
}

/** `userId` is only needed with the service-role client (cron), which is not limited by RLS. */
export async function loadSchool(supabase: SupabaseClient, now = new Date(), userId?: string): Promise<SchoolData> {
  return normalize(await loadSnapshots(supabase, userId), now);
}

export function hasData(s: SchoolData) {
  return Boolean(s.sources.moodle || s.sources.teams);
}

/** Compact overview for the model (keeps tokens low). */
export function overview(s: SchoolData, area?: Area) {
  const tasks = s.tasks.filter((t) => !area || t.area === area);
  const exams = s.exams.filter((e) => !area || e.area === area);
  const notDone = tasks.filter((t) => t.state !== "done");
  return {
    sources: Object.values(s.sources)
      .filter((x): x is SourceStatus => x !== null && (!area || x.area === area))
      .map((x) => ({
        area: x.area === "lehre" ? "Lehre (Moodle)" : "BM (Teams/OneNote)",
        data_as_of: x.dataAsOf,
        last_run_status: x.lastRunStatus,
        last_run_failed: x.lastRunFailed,
        summary: x.summary,
      })),
    not_connected: (["lehre", "bm"] as const)
      .filter((a) => (!area || a === area) && !Object.values(s.sources).some((x) => x?.area === a))
      .map((a) => (a === "lehre" ? "Lehre (Moodle)" : "BM (Teams/OneNote)")),
    counts: {
      open: notDone.filter((t) => t.state === "open").length,
      overdue: notDone.filter((t) => t.state === "overdue").length,
      done: tasks.length - notDone.length,
    },
    not_done: notDone.map((t) => ({
      id: t.id,
      area: t.area,
      subject: t.subject,
      title: t.title,
      kind: t.kind,
      state: t.state,
      where_to_submit: t.kind === "submission" ? t.submission : undefined,
      due: t.due,
      effort: t.effort,
      note: t.note?.slice(0, 300),
    })),
    done: tasks
      .filter((t) => t.state === "done")
      .map((t) => ({
        id: t.id,
        subject: t.subject,
        title: t.title,
        points: t.points,
        note: t.expired ? "homework without submission, date passed" : undefined,
      })),
    upcoming_exams: exams
      .filter((e) => !e.past)
      .map((e) => ({
        id: e.id,
        area: e.area,
        subject: e.subject,
        title: e.title,
        date: e.date,
        learning_goals: e.goals,
        topics: e.topics,
        info: e.info,
        status: e.status,
      })),
    past_exams: exams.filter((e) => e.past).map((e) => ({ id: e.id, subject: e.subject, date: e.date })),
  };
}

/** Full details for one task or exam id (case-insensitive), from any source. */
export function detail(s: SchoolData, id: string) {
  const key = id.trim().toUpperCase();
  const task = s.tasks.find((t) => t.id.toUpperCase() === key);
  if (task) return { kind: "task", ...task };
  const exam = s.exams.find((e) => e.id.toUpperCase() === key);
  if (exam) return { kind: "exam", ...exam };
  return null;
}
