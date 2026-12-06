import type { SchoolData, SchoolExam, SchoolTask } from "@/lib/jarvis/school";

export type { SchoolData, SchoolExam, SchoolTask };

export async function fetchSchool(): Promise<SchoolData> {
  const res = await fetch("/api/school", { cache: "no-store" });
  if (!res.ok) throw new Error("Could not load your school data.");
  return (await res.json()) as SchoolData;
}

export const AREA_LABEL = { lehre: "Lehre", bm: "BM" } as const;

/** Whole calendar days from today to the date (negative = past). */
export function daysUntil(iso: string, now = new Date()) {
  const d = new Date(iso);
  const a = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const b = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((b - a) / 86_400_000);
}

export function relDay(iso: string, now = new Date()) {
  const n = daysUntil(iso, now);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

export function fmtDate(iso: string | null | undefined, withTime = false) {
  if (!iso) return "–";
  const hasTime = withTime && !/^\d{4}-\d{2}-\d{2}$/.test(iso);
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(hasTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/** Older than 3 days: the agent probably did not run. */
export function isStale(iso: string | null | undefined, now = new Date()) {
  return !iso || now.getTime() - new Date(iso).getTime() > 3 * 86_400_000;
}

/** Link that opens a new chat with a prepared question. */
export function askHref(text: string) {
  return `/?ask=${encodeURIComponent(text)}`;
}

export function taskQuestion(t: SchoolTask) {
  return `Let's work on ${t.id} "${t.title}" (${t.subject}). What exactly do I have to do, and how should I start?`;
}

export function examQuestion(e: SchoolExam) {
  const when = e.date ? ` on ${fmtDate(e.date)}` : "";
  return `Help me prepare for ${e.id} "${e.title}" (${e.subject})${when}. What are the learning goals, and can you make me a study plan until then?`;
}

/* ---------- Apple Calendar sync of exams + submissions ---------- */

export type CalendarSyncResult = {
  calendar: string;
  createdCalendar: boolean;
  exams: number;
  submissions: number;
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
};

const SYNC_KEY = "jarvis.schoolCalendarSync";
const SYNC_EVERY_MS = 60 * 60_000;

export type SyncState =
  | { status: "off" }
  | { status: "ok"; at: number; result: CalendarSyncResult }
  | { status: "error"; at: number; error: string };

export function lastSync(): SyncState | null {
  try {
    return JSON.parse(localStorage.getItem(SYNC_KEY) ?? "null");
  } catch {
    return null;
  }
}

export async function syncSchoolCalendar(): Promise<SyncState> {
  let state: SyncState;
  try {
    const res = await fetch("/api/calendar/school-sync", { method: "POST" });
    const data = await res.json();
    state =
      res.status === 400
        ? { status: "off" }
        : res.ok
          ? { status: "ok", at: Date.now(), result: data }
          : { status: "error", at: Date.now(), error: data.error ?? "Sync failed." };
  } catch {
    state = { status: "error", at: Date.now(), error: "Sync failed." };
  }
  localStorage.setItem(SYNC_KEY, JSON.stringify(state));
  return state;
}

/** Syncs at most once an hour (also after a failure), so opening Jarvis keeps the calendar current. */
export async function autoSyncSchoolCalendar(): Promise<SyncState | null> {
  const last = lastSync();
  if (last && last.status !== "off" && Date.now() - last.at < SYNC_EVERY_MS) return last;
  return syncSchoolCalendar();
}
