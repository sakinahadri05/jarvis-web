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

export type Briefing = { day: string; content: string; conversationId: string | null; createdAt: string };

/** Time zone for the scheduled briefing (the cron has no browser). */
export function briefingTimeZone(): string {
  return process.env.BRIEFING_TIME_ZONE?.trim() || "Europe/Zurich";
}

export async function getBriefing(supabase: SupabaseClient, userId: string, day: string): Promise<Briefing | null> {
  const { data } = await supabase
    .from("briefings")
    .select("day, content, conversation_id, created_at")
    .eq("user_id", userId)
    .eq("day", day)
    .maybeSingle();
  return data
    ? { day: data.day, content: data.content, conversationId: data.conversation_id, createdAt: data.created_at }
    : null;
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
      .select("day, content, conversation_id, created_at")
      .single();
    if (error || !row) throw new Error("Could not save the briefing.");
    return { day: row.day, content: row.content, conversationId: row.conversation_id, createdAt: row.created_at };
  })();

  running.set(key, job);
  try {
    return await job;
  } finally {
    running.delete(key);
  }
}

/* ---------- data ---------- */

type BriefingData = Awaited<ReturnType<typeof collectData>>;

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
        rain_chance: Math.max(...hours.map((h) => h.precipitation)),
      },
    ];
  });
  return {
    place: w.location,
    now: { temperature: w.temperature, feels_like: w.feelsLike, condition: w.condition, wind_kmh: w.windSpeed },
    today: { min: w.min, max: w.max, rain_chance: w.daily[0]?.precipitation ?? 0, sunrise: w.sunrise?.slice(11), sunset: w.sunset?.slice(11) },
    dayparts,
    tomorrow: w.daily[1] ? { min: w.daily[1].min, max: w.daily[1].max, condition: describeWeatherCode(w.daily[1].code) } : undefined,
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
You are writing the user's morning briefing. Use ONLY the JSON data you get; never invent events, deadlines or numbers.
Format: Markdown, short (about 120-180 words), easy to read on a phone. No tables, no top heading.
1. One short greeting line with the weekday (use their name if you know it).
2. **Weather** - one or two lines: now, high/low, rain or wind worth knowing, what to wear if useful.
3. **Today** - calendar events of today with times; add tomorrow only if something notable is early or important.
4. **School** - in this order: overdue submissions, submissions due in the next 3 days (with where to submit),
   exams in the next 14 days with a countdown. For the nearest exam suggest one concrete study step for today.
   Homework without submission only in a half sentence, if at all.
5. One short closing line.
Skip a section that has no data. If a source failed, is not connected or its data is older than 2 days, say so in one short line.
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
        { role: "user", content: `Briefing data:\n${JSON.stringify(data)}` },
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
  const lines = [`Good morning. Here is ${d.date}.`];
  const w = d.weather;
  if ("now" in w && w.now && w.today) {
    lines.push(`**Weather** - ${w.place}: ${w.now.temperature}° and ${w.now.condition.toLowerCase()}, today ${w.today.min}° to ${w.today.max}°, rain chance ${w.today.rain_chance}%.`);
  }
  const c = d.calendar;
  if ("today" in c && c.today) {
    lines.push(c.today.length ? `**Today** - ${c.today.map((e) => `${e.title} (${e.when})`).join("; ")}.` : "**Today** - nothing in your calendar.");
  }
  const s = d.school;
  if ("overdue" in s && s.overdue) {
    const parts = [
      ...s.overdue.map((t) => `overdue: ${t.subject} ${t.title}`),
      ...(s.due_next_3_days ?? []).map((t) => `${t.subject} ${t.title} due in ${t.in_days} day(s)`),
      ...(s.exams_next_14_days ?? []).map((e) => `exam ${e.subject} ${e.title} in ${e.in_days} day(s)`),
    ];
    lines.push(parts.length ? `**School** - ${parts.join("; ")}.` : "**School** - nothing urgent.");
  }
  return lines.join("\n\n");
}
