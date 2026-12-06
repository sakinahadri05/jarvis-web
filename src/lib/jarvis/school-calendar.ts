import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addDays,
  calendarObjects,
  ensureCalendar,
  foldLine,
  icsText,
  putObject,
  removeObject,
  SCHOOL_CALENDAR,
} from "./calendar";
import { loadSchool, type SchoolData } from "./school";

// Writes upcoming school exams and submissions (Moodle + Teams) into a calendar Jarvis owns.
// Each item has a stable UID, so a sync creates new ones, updates changed ones and removes
// ones that are done or gone. Only events with our UID prefix are ever touched.

const PREFIX = "jarvis-school-";
const COLOR = "#2BB3E0";
const NOTE = "Von Jarvis eingetragen. Änderungen hier werden beim nächsten Abgleich überschrieben.";

type Item = { uid: string; title: string; date: string; notes: string[]; url?: string; alarm: string };

export type SyncResult = {
  calendar: string;
  createdCalendar: boolean;
  exams: number;
  submissions: number;
  created: number;
  updated: number;
  deleted: number;
  unchanged: number;
};

export async function syncSchoolCalendar(supabase: SupabaseClient, userId?: string): Promise<SyncResult> {
  const items = schoolItems(await loadSchool(supabase, new Date(), userId));
  const { calendar, created: createdCalendar } = await ensureCalendar(SCHOOL_CALENDAR, COLOR);

  const existing = new Map<string, Awaited<ReturnType<typeof calendarObjects>>[number]>();
  const unfolded = new Map<string, string>();
  for (const obj of await calendarObjects(calendar)) {
    const data = typeof obj.data === "string" ? obj.data.replace(/\r?\n[ \t]/g, "") : "";
    const uid = /^UID:(.+)$/m.exec(data)?.[1]?.trim();
    if (uid?.startsWith(PREFIX)) {
      existing.set(uid, obj);
      unfolded.set(uid, data);
    }
  }

  const result: SyncResult = {
    calendar: SCHOOL_CALENDAR,
    createdCalendar,
    exams: items.filter((i) => i.uid.startsWith(`${PREFIX}exam-`)).length,
    submissions: items.filter((i) => i.uid.startsWith(`${PREFIX}task-`)).length,
    created: 0,
    updated: 0,
    deleted: 0,
    unchanged: 0,
  };

  for (const item of items) {
    const { ics, hash } = toIcs(item);
    const old = existing.get(item.uid);
    existing.delete(item.uid);
    if (!old) {
      await putObject(calendar, `${item.uid}.ics`, ics);
      result.created++;
    } else if (unfolded.get(item.uid)?.includes(`X-JARVIS-HASH:${hash}`)) {
      result.unchanged++;
    } else {
      await putObject(calendar, `${item.uid}.ics`, ics, old);
      result.updated++;
    }
  }
  for (const stale of existing.values()) {
    await removeObject(stale);
    result.deleted++;
  }
  return result;
}

/** Upcoming exams and open submissions as all-day events. Homework without submission is left out. */
function schoolItems(s: SchoolData): Item[] {
  const today = new Date().toISOString().slice(0, 10);
  const items: Item[] = [];
  const examDays = new Set<string>();

  for (const e of s.exams) {
    const date = dateOf(e.date);
    if (!date || e.past || date < today) continue;
    examDays.add(`${e.subject.toLowerCase()}|${date}`);
    items.push({
      uid: `${PREFIX}exam-${slug(e.source)}-${slug(e.key)}`,
      title: `📝 ${/prüf|test|exam|leistungsbeurteil/i.test(e.title) ? "" : "Prüfung "}${e.subject}: ${e.title}`,
      date,
      notes: [
        e.topics && `Themen: ${e.topics}`,
        e.goals && `Lernziele: ${e.goals}`,
        e.info,
        e.status && `Status: ${e.status}`,
        e.origin && `Quelle: ${e.origin}`,
      ].filter((x): x is string => Boolean(x)),
      alarm: "-P2DT6H", // two days before, 18:00
    });
  }

  for (const t of s.tasks) {
    const date = dateOf(t.due);
    if (!date || t.state === "done" || t.expired || t.kind === "homework") continue;
    const isExam = t.kind === "exam";
    if (isExam && (date < today || examDays.has(`${t.subject.toLowerCase()}|${date}`))) continue;
    const time = /T(\d{2}:\d{2})/.exec(t.due ?? "")?.[1];
    items.push({
      uid: `${PREFIX}task-${slug(t.source)}-${slug(t.key)}`,
      title: `${isExam ? "📝 Prüfung" : "📤 Abgabe"} ${t.subject}: ${t.title}${time && time !== "00:00" ? ` (bis ${time})` : ""}`,
      date,
      notes: [
        t.submission && `Abgabe: ${t.submission}`,
        t.description,
        t.todo?.length ? `To-do:\n- ${t.todo.join("\n- ")}` : undefined,
        t.note,
        t.points && `Punkte: ${t.points}`,
      ].filter((x): x is string => Boolean(x)),
      url: t.link,
      alarm: "-PT6H", // day before, 18:00
    });
  }
  return items;
}

function toIcs(item: Item): { ics: string; hash: string } {
  const notes = [...item.notes, NOTE].join("\n\n").slice(0, 3000);
  const body = [
    `UID:${item.uid}`,
    `DTSTART;VALUE=DATE:${item.date.replaceAll("-", "")}`,
    `DTEND;VALUE=DATE:${addDays(item.date, 1).replaceAll("-", "")}`,
    `SUMMARY:${icsText(item.title)}`,
    `DESCRIPTION:${icsText(notes)}`,
    ...(item.url && /^https?:\/\//.test(item.url) ? [`URL:${item.url}`] : []),
    "TRANSP:TRANSPARENT",
    "CATEGORIES:Schule",
  ];
  const hash = createHash("sha256").update(body.join("\n") + item.alarm).digest("hex").slice(0, 16);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Jarvis//School//DE",
    "BEGIN:VEVENT",
    ...body,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`,
    `X-JARVIS-HASH:${hash}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(item.title)}`,
    `TRIGGER:${item.alarm}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return { ics: lines.map(foldLine).join("\r\n") + "\r\n", hash };
}

function dateOf(v: string | null | undefined): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(v ?? "");
  return m && !Number.isNaN(Date.parse(m[1])) ? m[1] : null;
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "x";
