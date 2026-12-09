import "server-only";
import { createDAVClient, type DAVCalendar, type DAVCalendarObject } from "tsdav";

// Apple iCloud calendar over CalDAV. Needs an app-specific password
// (appleid.apple.com -> Sign-In and Security -> App-Specific Passwords), never the real Apple ID password.

const SERVER = "https://caldav.icloud.com";

/** Calendar that Saki owns and fills with school exams and submissions. */
export const SCHOOL_CALENDAR = "Schule (Saki)";
/** Earlier names of that calendar (the assistant used to be called Jarvis). */
const LEGACY_SCHOOL_CALENDARS = ["Schule (Jarvis)"];

export function isSchoolCalendar(name: string): boolean {
  return name === SCHOOL_CALENDAR || LEGACY_SCHOOL_CALENDARS.includes(name);
}

export type CalendarEvent = {
  calendar: string;
  title: string;
  /** ISO time in UTC for timed events, YYYY-MM-DD for all-day events. */
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  notes?: string;
};

export class CalendarError extends Error {}

export function calendarConfigured(): boolean {
  return Boolean(process.env.ICLOUD_USERNAME && process.env.ICLOUD_APP_PASSWORD);
}

type Client = Awaited<ReturnType<typeof createDAVClient>>;
let clientPromise: Promise<Client> | null = null;
let calendarCache: { at: number; list: DAVCalendar[] } | null = null;

async function client(): Promise<Client> {
  if (!calendarConfigured()) throw new CalendarError("Apple Calendar is not connected (ICLOUD_USERNAME / ICLOUD_APP_PASSWORD missing).");
  if (!clientPromise) {
    clientPromise = createDAVClient({
      serverUrl: SERVER,
      credentials: { username: process.env.ICLOUD_USERNAME!, password: process.env.ICLOUD_APP_PASSWORD! },
      authMethod: "Basic",
      defaultAccountType: "caldav",
    }).catch((err) => {
      clientPromise = null;
      const msg = err instanceof Error ? err.message : String(err);
      throw new CalendarError(
        /401|unauthor|invalid credentials/i.test(msg)
          ? "iCloud rejected the login. Check ICLOUD_USERNAME and the app-specific password."
          : `Could not reach iCloud Calendar: ${msg}`,
      );
    });
  }
  return clientPromise;
}

/** Event calendars (no reminder lists), cached for 10 minutes. */
async function calendars(): Promise<DAVCalendar[]> {
  if (calendarCache && Date.now() - calendarCache.at < 10 * 60_000) return calendarCache.list;
  const c = await client();
  const list = (await c.fetchCalendars()).filter((cal) => !cal.components || cal.components.includes("VEVENT"));
  calendarCache = { at: Date.now(), list };
  return list;
}

const nameOf = (cal: DAVCalendar) => (typeof cal.displayName === "string" && cal.displayName) || "Calendar";

export async function listCalendarNames(): Promise<string[]> {
  return (await calendars()).map(nameOf);
}

/** All events overlapping [from, to), sorted by start. Recurring events are expanded. */
export async function listEvents(from: Date, to: Date, timeZone: string): Promise<CalendarEvent[]> {
  const c = await client();
  const cals = await calendars();
  const range = { start: from.toISOString(), end: to.toISOString() };
  const perCal = await Promise.all(
    cals.map(async (cal) => {
      const objects = await c.fetchCalendarObjects({ calendar: cal, timeRange: range, expand: true });
      return objects.flatMap((o) => (typeof o.data === "string" ? parseEvents(o.data, nameOf(cal), from, to, timeZone) : []));
    }),
  );
  const seen = new Set<string>();
  return perCal
    .flat()
    .filter((e) => {
      const k = `${e.calendar}|${e.title}|${e.start}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => startMs(a, timeZone) - startMs(b, timeZone));
}

export type NewEvent = {
  title: string;
  /** Local wall-clock time in the user's time zone, "YYYY-MM-DDTHH:mm", or "YYYY-MM-DD" for all-day. */
  start: string;
  end?: string;
  allDay?: boolean;
  location?: string;
  notes?: string;
  calendar?: string;
};

export async function createEvent(input: NewEvent, timeZone: string): Promise<CalendarEvent & { calendar: string }> {
  const c = await client();
  const cals = await calendars();
  if (!cals.length) throw new CalendarError("No iCloud calendar found.");
  const wanted = (input.calendar || process.env.ICLOUD_DEFAULT_CALENDAR || "").toLowerCase();
  const own = cals.filter((x) => !isSchoolCalendar(nameOf(x)));
  const cal = (wanted && cals.find((x) => nameOf(x).toLowerCase() === wanted)) || own[0] || cals[0];

  const allDay = input.allDay ?? /^\d{4}-\d{2}-\d{2}$/.test(input.start);
  let startLine: string;
  let endLine: string;
  let event: CalendarEvent;
  if (allDay) {
    const s = input.start.slice(0, 10);
    const e = input.end ? input.end.slice(0, 10) : addDays(s, 1);
    if (!isDate(s) || !isDate(e) || e <= s) throw new CalendarError("Invalid all-day dates.");
    startLine = `DTSTART;VALUE=DATE:${s.replaceAll("-", "")}`;
    endLine = `DTEND;VALUE=DATE:${e.replaceAll("-", "")}`;
    event = { calendar: nameOf(cal), title: input.title, start: s, end: e, allDay: true };
  } else {
    const s = localToUtc(input.start, timeZone);
    const e = input.end ? localToUtc(input.end, timeZone) : new Date(s.getTime() + 60 * 60_000);
    if (e <= s) throw new CalendarError("The end must be after the start.");
    startLine = `DTSTART:${icsUtc(s)}`;
    endLine = `DTEND:${icsUtc(e)}`;
    event = { calendar: nameOf(cal), title: input.title, start: s.toISOString(), end: e.toISOString(), allDay: false };
  }
  if (input.location) event.location = input.location;
  if (input.notes) event.notes = input.notes;

  const uid = `${crypto.randomUUID()}@jarvis`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Saki//Calendar//EN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${icsUtc(new Date())}`,
    startLine,
    endLine,
    `SUMMARY:${icsText(input.title)}`,
    ...(input.location ? [`LOCATION:${icsText(input.location)}`] : []),
    ...(input.notes ? [`DESCRIPTION:${icsText(input.notes)}`] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  const res = await c.createCalendarObject({ calendar: cal, iCalString: lines.join("\r\n") + "\r\n", filename: `${uid}.ics` });
  if (!res.ok) throw new CalendarError(`iCloud did not save the event (HTTP ${res.status}).`);
  return event;
}

/* ---------- low-level access for the school sync ---------- */

/** Finds the calendar by name or creates it (MKCALENDAR in the user's calendar home). */
export async function ensureCalendar(name: string, color: string): Promise<{ calendar: DAVCalendar; created: boolean }> {
  const all = await calendars();
  const found = all.find((c) => nameOf(c) === name);
  if (found) return { calendar: found, created: false };
  if (name === SCHOOL_CALENDAR) {
    const legacy = all.find((c) => LEGACY_SCHOOL_CALENDARS.includes(nameOf(c)));
    if (legacy) {
      await renameCalendar(legacy, name);
      return { calendar: legacy, created: false };
    }
  }
  const c = await client();
  const any = (await c.fetchCalendars())[0];
  if (!any) throw new CalendarError("No iCloud calendar home found.");
  const home = any.url.replace(/[^/]+\/?$/, "");
  const url = `${home}${crypto.randomUUID()}/`;
  const res = await c.makeCalendar({
    url,
    props: {
      displayname: name,
      "c:supported-calendar-component-set": { "c:comp": { _attributes: { name: "VEVENT" } } },
      "ca:calendar-color": color,
    },
  });
  if (res.some((r) => r.ok === false || (r.status && r.status >= 400))) {
    throw new CalendarError(`iCloud did not create the calendar "${name}". Create it yourself in the Calendar app, then sync again.`);
  }
  calendarCache = null;
  const created = (await calendars()).find((x) => nameOf(x) === name);
  if (!created) throw new CalendarError(`Calendar "${name}" not found after creating it. Try again in a minute.`);
  return { calendar: created, created: true };
}

/** Best effort: keeps the old calendar (and its events) and only changes its name. */
async function renameCalendar(calendar: DAVCalendar, name: string): Promise<void> {
  try {
    const res = await (await client()).davRequest({
      url: calendar.url,
      init: {
        method: "PROPPATCH",
        namespace: "d",
        body: {
          "d:propertyupdate": {
            _attributes: { "xmlns:d": "DAV:" },
            "d:set": { "d:prop": { "d:displayname": name } },
          },
        },
      },
    });
    if (res.every((r) => r.ok !== false && !(r.status && r.status >= 400))) {
      calendar.displayName = name;
      calendarCache = null;
    }
  } catch {
    // Keep using the calendar under its old name.
  }
}

export async function calendarObjects(calendar: DAVCalendar): Promise<DAVCalendarObject[]> {
  return (await client()).fetchCalendarObjects({ calendar });
}

/** Creates the object, or replaces it when `existing` is given. */
export async function putObject(calendar: DAVCalendar, filename: string, ics: string, existing?: DAVCalendarObject) {
  const c = await client();
  const res = existing
    ? await c.updateCalendarObject({ calendarObject: { url: existing.url, etag: existing.etag, data: ics } })
    : await c.createCalendarObject({ calendar, filename, iCalString: ics });
  if (!res.ok) throw new CalendarError(`iCloud refused ${filename} (HTTP ${res.status}).`);
}

export async function removeObject(obj: DAVCalendarObject) {
  const res = await (await client()).deleteCalendarObject({ calendarObject: obj });
  if (!res.ok && res.status !== 404) throw new CalendarError(`iCloud did not delete an event (HTTP ${res.status}).`);
}

const FOLD = "\r\n ";

/** Folds a content line to 75 octets as RFC 5545 asks. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join(FOLD);
}

export { icsText };

/* ---------- formatting helpers for tools / API ---------- */

export function formatEvent(e: CalendarEvent, timeZone: string) {
  const day = (d: Date) =>
    d.toLocaleDateString("en-GB", { timeZone, weekday: "short", day: "numeric", month: "short", year: "numeric" });
  const time = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  if (e.allDay) {
    const last = addDays(e.end, -1);
    const s = day(new Date(`${e.start}T12:00:00Z`));
    return { ...e, when: last > e.start ? `${s} – ${day(new Date(`${last}T12:00:00Z`))} (all day)` : `${s} (all day)` };
  }
  const s = new Date(e.start);
  const en = new Date(e.end);
  const sameDay = day(s) === day(en);
  return { ...e, when: `${day(s)}, ${time(s)}–${sameDay ? time(en) : `${day(en)} ${time(en)}`}` };
}

/** Start of the given local day ("YYYY-MM-DD") in the time zone, as a UTC Date. */
export function dayStart(date: string, timeZone: string): Date {
  return localToUtc(`${date}T00:00`, timeZone);
}

/** Today's date "YYYY-MM-DD" in the time zone. */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------- iCalendar parsing ---------- */

type Prop = { name: string; params: Record<string, string>; value: string };
type Stamp = { date: string; ms: number; allDay: boolean };

function parseEvents(ics: string, calendar: string, from: Date, to: Date, timeZone: string): CalendarEvent[] {
  const lines = ics.replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const blocks: Prop[][] = [];
  let cur: Prop[] | null = null;
  let depth = 0;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = [];
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (line === "END:VEVENT") {
      blocks.push(cur);
      cur = null;
      continue;
    }
    if (line.startsWith("BEGIN:")) depth++;
    else if (line.startsWith("END:")) depth--;
    else if (depth === 0) {
      const p = parseProp(line);
      if (p) cur.push(p);
    }
  }

  // Instances replaced by an override (RECURRENCE-ID) must not come from the RRULE as well.
  const overridden = new Set<string>();
  for (const b of blocks) {
    const rid = get(b, "RECURRENCE-ID");
    const uid = get(b, "UID")?.value;
    if (rid && uid) {
      const s = stamp(rid, timeZone);
      if (s) overridden.add(`${uid}|${s.ms}`);
    }
  }

  const out: CalendarEvent[] = [];
  for (const b of blocks) {
    if (get(b, "STATUS")?.value === "CANCELLED") continue;
    const dtstart = get(b, "DTSTART");
    const start = dtstart && stamp(dtstart, timeZone);
    if (!start) continue;
    const dtend = get(b, "DTEND");
    let end = dtend ? stamp(dtend, timeZone) : null;
    if (!end) {
      const dur = get(b, "DURATION")?.value;
      const ms = dur ? durationMs(dur) : start.allDay ? 86_400_000 : 0;
      end = { allDay: start.allDay, ms: start.ms + ms, date: start.allDay ? addDays(start.date, Math.max(1, Math.round(ms / 86_400_000))) : "" };
    }
    const base = {
      calendar,
      title: unescape(get(b, "SUMMARY")?.value ?? "(no title)"),
      location: get(b, "LOCATION") ? unescape(get(b, "LOCATION")!.value) : undefined,
      notes: get(b, "DESCRIPTION") ? unescape(get(b, "DESCRIPTION")!.value).slice(0, 500) : undefined,
    };
    const length = end.ms - start.ms;
    const rrule = get(b, "RRULE")?.value;
    const uid = get(b, "UID")?.value ?? "";
    const starts = rrule && !get(b, "RECURRENCE-ID") ? expand(start, rrule, exdates(b, timeZone), to, timeZone) : [start];
    for (const s of starts) {
      if (rrule && overridden.has(`${uid}|${s.ms}`)) continue;
      const eMs = s.ms + length;
      if (eMs <= from.getTime() || s.ms >= to.getTime()) continue;
      out.push(
        s.allDay
          ? { ...base, start: s.date, end: addDays(s.date, Math.max(1, Math.round(length / 86_400_000))), allDay: true }
          : { ...base, start: new Date(s.ms).toISOString(), end: new Date(eMs).toISOString(), allDay: false },
      );
    }
  }
  return out.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined)) as CalendarEvent);
}

function parseProp(line: string): Prop | null {
  // NAME;PARAM=a;PARAM2="b:c":VALUE  (a colon inside quotes is not the separator)
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') inQuote = !inQuote;
    else if (line[i] === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const [name, ...rawParams] = line.slice(0, colon).split(";");
  const params: Record<string, string> = {};
  for (const p of rawParams) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}

const get = (b: Prop[], name: string) => b.find((p) => p.name === name);

function stamp(p: Prop, timeZone: string): Stamp | null {
  const v = p.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4] || p.params.VALUE === "DATE") return { date, ms: Date.parse(`${date}T00:00:00Z`), allDay: true };
  const local = `${date}T${m[4]}:${m[5]}:${m[6]}`;
  const ms = m[7] ? Date.parse(`${local}Z`) : localToUtc(local, validZone(p.params.TZID) ?? timeZone).getTime();
  return { date, ms, allDay: false };
}

function exdates(b: Prop[], timeZone: string): Set<number> {
  const set = new Set<number>();
  for (const p of b.filter((x) => x.name === "EXDATE")) {
    for (const v of p.value.split(",")) {
      const s = stamp({ ...p, value: v }, timeZone);
      if (s) set.add(s.ms);
    }
  }
  return set;
}

/** Fallback when the server did not expand a recurring event. Covers the common RRULE forms. */
function expand(start: Stamp, rrule: string, ex: Set<number>, to: Date, timeZone: string): Stamp[] {
  const r = Object.fromEntries(rrule.split(";").map((kv) => kv.split("=") as [string, string]));
  const freq = r.FREQ;
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? stamp({ name: "UNTIL", params: {}, value: r.UNTIL }, timeZone)?.ms ?? Infinity : Infinity;
  const days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const byDay = freq === "WEEKLY" && r.BYDAY ? r.BYDAY.split(",").map((d: string) => days.indexOf(d.slice(-2))).filter((d: number) => d >= 0) : null;

  // Work on the local wall-clock time so DST changes keep the same hour.
  const wall = start.allDay
    ? `${start.date}T00:00`
    : new Date(start.ms).toLocaleString("sv-SE", { timeZone, hour12: false }).replace(" ", "T").slice(0, 16);
  const time = wall.slice(11);
  const at = (date: string): Stamp =>
    start.allDay ? { date, ms: Date.parse(`${date}T00:00:00Z`), allDay: true } : { date, ms: localToUtc(`${date}T${time}`, timeZone).getTime(), allDay: false };

  const out: Stamp[] = [];
  let n = 0;
  const push = (s: Stamp) => {
    n++;
    if (!ex.has(s.ms)) out.push(s);
  };
  const first = wall.slice(0, 10);
  for (let i = 0; i < 1000 && n < count; i++) {
    let dates: string[];
    if (freq === "DAILY") dates = [addDays(first, i * interval)];
    else if (freq === "WEEKLY") {
      const weekStart = addDays(first, i * 7 * interval);
      if (!byDay) dates = [weekStart];
      else {
        const dow = new Date(`${first}T12:00:00Z`).getUTCDay();
        const monday = addDays(weekStart, -((dow + 6) % 7));
        dates = byDay
          .map((d: number) => addDays(monday, (d + 6) % 7))
          .sort()
          .filter((d: string) => d >= first);
      }
    } else if (freq === "MONTHLY" || freq === "YEARLY") {
      const [y, mo, d] = first.split("-").map(Number);
      const months = freq === "MONTHLY" ? i * interval : i * interval * 12;
      const dt = new Date(Date.UTC(y, mo - 1 + months, d, 12));
      dates = dt.getUTCDate() === d ? [dt.toISOString().slice(0, 10)] : [];
    } else return [start];
    for (const date of dates) {
      const s = at(date);
      if (s.ms > until || s.ms >= to.getTime() || n >= count) return out;
      push(s);
    }
  }
  return out;
}

function durationMs(d: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d);
  if (!m) return 0;
  const [, sign, w, dd, h, mi, s] = m;
  const ms = ((+(w ?? 0) * 7 + +(dd ?? 0)) * 86400 + +(h ?? 0) * 3600 + +(mi ?? 0) * 60 + +(s ?? 0)) * 1000;
  return sign === "-" ? -ms : ms;
}

const unescape = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsUtc = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const startMs = (e: CalendarEvent, tz: string) => (e.allDay ? dayStart(e.start, tz).getTime() : Date.parse(e.start));

function validZone(tz: string | undefined): string | undefined {
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

/** "YYYY-MM-DDTHH:mm[:ss]" as wall-clock time in `timeZone` -> UTC Date. */
export function localToUtc(local: string, timeZone: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(local.trim());
  if (!m) throw new CalendarError(`Invalid date/time "${local}". Use YYYY-MM-DDTHH:mm.`);
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  let ms = guess - offset(guess, timeZone);
  ms = guess - offset(ms, timeZone);
  return new Date(ms);
}

function offset(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second")) - Math.floor(ms / 1000) * 1000;
}
