import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describeWeatherCode, defaultCity, getWeatherDetail, searchPlaces } from "@/lib/weather";
import { addDays, calendarConfigured, dayStart, formatEvent, isSchoolCalendar, listEvents, todayIn } from "./calendar";
import { memoriesForPrompt, type Memory } from "./memory";
import { streamCompletion } from "./openrouter";
import { LANGUAGE_RULE, PERSONA } from "./persona";
import { loadSchool } from "./school";

// Morning briefing: weather, today's calendar and what is due at school, written by the model
// from real data only. One per user and day, stored in `briefings` and posted as a chat.

export type Briefing = {
  day: string;
  content: string;
  conversationId: string | null;
  createdAt: string;
  /** The facts the text was written from (shown as cards on the briefing screen). */
  data: BriefingData | null;
};

const SELECT = "day, content, data, conversation_id, created_at";

type Row = { day: string; content: string; data: unknown; conversation_id: string | null; created_at: string };

const fromRow = (r: Row): Briefing => ({
  day: r.day,
  content: r.content,
  conversationId: r.conversation_id,
  createdAt: r.created_at,
  data: (r.data as BriefingData | null) ?? null,
});

/** Time zone for the scheduled briefing (the cron has no browser). */
export function briefingTimeZone(): string {
  return process.env.BRIEFING_TIME_ZONE?.trim() || "Europe/Zurich";
}

export async function getBriefing(supabase: SupabaseClient, userId: string, day: string): Promise<Briefing | null> {
  const { data } = await supabase
    .from("briefings")
    .select(SELECT)
    .eq("user_id", userId)
    .eq("day", day)
    .maybeSingle();
  return data ? fromRow(data as Row) : null;
}

// Two calls at the same time (e.g. widget + cron) must not create two briefings.
const running = new Map<string, Promise<Briefing>>();

/**
 * Today's briefing for the user: returns the stored one, or creates it.
 * `force` writes a fresh one (the old chat is replaced).
 * Works with the user's client (RLS) and with the service-role client (cron).
 */
export async function ensureBriefing(
  supabase: SupabaseClient,
  userId: string,
  timeZone: string,
  opts: { force?: boolean } = {},
): Promise<Briefing> {
  const day = todayIn(timeZone);
  const key = `${userId}|${day}`;
  const pending = running.get(key);
  if (pending) return pending;

  const job = (async () => {
    const existing = await getBriefing(supabase, userId, day);
    if (existing && !opts.force) return existing;

    const data = await collectData(supabase, userId, timeZone, day);
    const content = await writeBriefing(supabase, userId, timeZone, data);

    if (existing?.conversationId) {
      await supabase.from("conversations").delete().eq("id", existing.conversationId).eq("user_id", userId);
    }
    const title = `☀️ Briefing · ${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    })}`;
    const { data: conv } = await supabase
      .from("conversations")
      .insert({ user_id: userId, title })
      .select("id")
      .single();
    const conversationId = (conv?.id as string | undefined) ?? null;
    if (conversationId) {
      await supabase.from("messages").insert({ conversation_id: conversationId, user_id: userId, role: "assistant", content });
    }

    const { data: row, error } = await supabase
      .from("briefings")
      .upsert({ user_id: userId, day, content, data, conversation_id: conversationId }, { onConflict: "user_id,day" })
      .select(SELECT)
      .single();
    if (error || !row) throw new Error("Could not save the briefing.");
    return fromRow(row as Row);
  })();

  running.set(key, job);
  try {
    return await job;
  } finally {
    running.delete(key);
  }
}

/* ---------- data ---------- */

export type BriefingData = Awaited<ReturnType<typeof collectData>>;

async function collectData(supabase: SupabaseClient, userId: string, timeZone: string, today: string) {
  const [weather, calendar, school] = await Promise.all([
    weatherPart(timeZone).catch(() => ({ error: "Weather is unavailable right now." })),
    calendarPart(today, timeZone).catch((e: unknown) => ({
      error: e instanceof Error ? e.message : "Calendar is unavailable right now.",
    })),
    schoolPart(supabase, userId, today).catch(() => ({ error: "School data could not be loaded." })),
  ]);
  return {
    date: new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }),
    time_zone: timeZone,
    weather,
    calendar,
    school,
  };
}

async function weatherPart(timeZone: string) {
  const city = defaultCity();
  const place = (await searchPlaces(city))[0];
  if (!place) return { error: `Unknown city ${city}.` };
  const w = await getWeatherDetail(place, `${place.name}${place.country ? `, ${place.country}` : ""}`);
  // The hourly forecast starts now; group it into parts of today (local hours at the place).
  const today = todayIn(timeZone);
  const parts = [
    ["morning", 6, 12],
    ["afternoon", 12, 18],
    ["evening", 18, 23],
  ] as const;
  const dayparts = parts.flatMap(([name, from, to]) => {
    const hours = w.hourly.filter((h) => h.time.startsWith(today) && +h.time.slice(11, 13) >= from && +h.time.slice(11, 13) < to);
    if (!hours.length) return [];
    const codes = hours.map((h) => h.code);
    const common = codes.sort((a, b) => codes.filter((c) => c === b).length - codes.filter((c) => c === a).length)[0];
    return [
      {
        part: name,
        temperature: Math.round(hours.reduce((s, h) => s + h.temperature, 0) / hours.length),
        condition: describeWeatherCode(common),
        code: common,
        rain_chance: Math.max(...hours.map((h) => h.precipitation)),
      },
    ];
  });
  return {
    place: w.location,
    now: { temperature: w.temperature, feels_like: w.feelsLike, condition: w.condition, code: w.code, is_day: w.isDay, wind_kmh: w.windSpeed },
    today: { min: w.min, max: w.max, rain_chance: w.daily[0]?.precipitation ?? 0, sunrise: w.sunrise?.slice(11), sunset: w.sunset?.slice(11) },
    dayparts,
    // For the interactive chart on the briefing screen (not needed by the model, but cheap).
    hourly: w.hourly.slice(0, 18).map((h) => ({
      time: h.time.slice(11, 16),
      temperature: Math.round(h.temperature),
      code: h.code,
      is_day: h.isDay,
      rain_chance: h.precipitation,
    })),
    tomorrow: w.daily[1] ? { min: w.daily[1].min, max: w.daily[1].max, condition: describeWeatherCode(w.daily[1].code), code: w.daily[1].code } : undefined,
  };
}

async function calendarPart(today: string, timeZone: string) {
  if (!calendarConfigured()) return { connected: false };
  const events = (await listEvents(dayStart(today, timeZone), dayStart(addDays(today, 2), timeZone), timeZone)).filter(
    (e) => !isSchoolCalendar(e.calendar),
  );
  const dayOf = (e: (typeof events)[number]) =>
    e.allDay ? e.start : new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(e.start));
  const pick = (day: string) =>
    events
      .filter((e) => (e.allDay ? e.start <= day && day < e.end : dayOf(e) === day))
      .map((e) => {
        const f = formatEvent(e, timeZone);
        return { title: f.title, when: f.when, location: f.location };
      });
  return { connected: true, today: pick(today), tomorrow: pick(addDays(today, 1)) };
}

async function schoolPart(supabase: SupabaseClient, userId: string, today: string) {
  const s = await loadSchool(supabase, new Date(), userId);
  const connected = Boolean(s.sources.moodle || s.sources.teams);
  if (!connected) return { connected: false };
  const date = (v: string | null | undefined) => (v ?? "").slice(0, 10);
  const days = (d: string) => Math.round((Date.parse(`${d}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
  const task = (t: (typeof s.tasks)[number]) => ({
    subject: t.subject,
    title: t.title,
    due: date(t.due),
    in_days: days(date(t.due)),
    kind: t.kind ?? "submission",
    where_to_submit: t.submission,
  });
  const important = s.tasks.filter((t) => t.kind !== "homework" && !t.expired && t.due);
  return {
    connected: true,
    overdue: important.filter((t) => t.state === "overdue").map(task),
    due_next_3_days: important
      .filter((t) => t.state === "open" && days(date(t.due)) >= 0 && days(date(t.due)) <= 3)
      .map(task),
    homework_today_tomorrow: s.tasks
      .filter((t) => t.kind === "homework" && t.state === "open" && t.due && days(date(t.due)) >= 0 && days(date(t.due)) <= 1)
      .map(task),
    exams_next_14_days: s.exams
      .filter((e) => !e.past && e.date && days(date(e.date)) >= 0 && days(date(e.date)) <= 14)
      .map((e) => ({
        subject: e.subject,
        title: e.title,
        date: date(e.date),
        in_days: days(date(e.date)),
        topics: e.topics?.slice(0, 300),
        goals: e.goals?.slice(0, 300),
      })),
    sources: Object.values(s.sources)
      .filter((x) => x !== null)
      .map((x) => ({ area: x!.area, data_as_of: x!.dataAsOf, last_run_failed: x!.lastRunFailed })),
  };
}

/* ---------- writing ---------- */

const RULES = `
You are writing the user's morning briefing for a lock screen. Use ONLY the JSON data you get; never invent events, deadlines or numbers.
The screen already shows the weather, calendar and school data as cards, so do not repeat numbers or lists.
Your job is the judgement: what matters most today and what to do about it.
Format, exactly:
Line 1: one headline sentence, max 14 words, the single most important thing today. No greeting, no heading marks, no bold.
Then 2 or 3 bullet points ("- "), max 12 words each: concrete actions or tips (what to wear or bring,
what to submit first and where, one small study step for the nearest exam, a free evening to use).
Nothing else: no intro, no closing line, no section titles.
If a source failed, is not connected or its data is older than 2 days, one bullet may say so briefly.
`.trim();

async function writeBriefing(supabase: SupabaseClient, userId: string, timeZone: string, data: BriefingData): Promise<string> {
  const { data: mems } = await supabase
    .from("memories")
    .select("id, content, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(200);
  try {
    const result = await streamCompletion({
      messages: [
        {
          role: "system",
          content: [PERSONA, LANGUAGE_RULE, memoriesForPrompt((mems ?? []) as Memory[], timeZone), RULES].join("\n\n"),
        },
        { role: "user", content: `Briefing data:\n${JSON.stringify(data, (key, value) => (key === "hourly" ? undefined : value))}` },
      ],
      onText: () => {},
      signal: AbortSignal.timeout(60_000),
    });
    const text = result.content.trim();
    if (text) return text;
  } catch (err) {
    console.error("[briefing] model failed, using plain version", err);
  }
  return plainBriefing(data);
}

/** Fallback without the model, so a briefing always exists. */
function plainBriefing(d: BriefingData): string {
  const points: string[] = [];
  let headline = "A quiet day - nothing urgent.";
  const s = d.school;
  if ("overdue" in s && s.overdue?.length) {
    headline = `${s.overdue.length} school ${s.overdue.length === 1 ? "task is" : "tasks are"} overdue.`;
    points.push(`Start with ${s.overdue[0].subject}: ${s.overdue[0].title}.`);
  } else if ("due_next_3_days" in s && s.due_next_3_days?.length) {
    headline = `${s.due_next_3_days[0].subject} is due ${s.due_next_3_days[0].in_days === 0 ? "today" : `in ${s.due_next_3_days[0].in_days} days`}.`;
  }
  const w = d.weather;
  if ("now" in w && w.now && w.today && w.today.rain_chance >= 50) points.push("Take an umbrella, rain is likely.");
  const c = d.calendar;
  if ("today" in c && c.today && c.today.length === 0) points.push("Your calendar is free today.");
  return [headline, ...points.slice(0, 3).map((p) => `- ${p}`)].join("\n");
}
