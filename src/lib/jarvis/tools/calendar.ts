import {
  addDays,
  calendarConfigured,
  createEvent,
  dayStart,
  formatEvent,
  listCalendarNames,
  listEvents,
  todayIn,
} from "@/lib/jarvis/calendar";
import type { JarvisTool } from "./types";

const NOT_CONNECTED = {
  error:
    "Apple Calendar is not connected. The user must add ICLOUD_USERNAME and ICLOUD_APP_PASSWORD " +
    "(an app-specific password from appleid.apple.com) to .env.local and restart Jarvis.",
};

export const calendarEventsTool: JarvisTool = {
  name: "get_calendar_events",
  statusText: "Checking your calendar",
  description:
    "Read the user's Apple (iCloud) calendar: events in a date range, across all their calendars. " +
    "Use it for questions like 'what do I have tomorrow', 'am I free on Friday afternoon', 'when is X'. " +
    "Times in 'when' are already in the user's time zone. For school deadlines and exams use get_school_tasks instead.",
  parameters: {
    type: "object",
    properties: {
      from: { type: "string", description: "First day, YYYY-MM-DD. Default: today." },
      days: { type: "number", description: "Number of days to include (1-90). Default 7." },
      query: { type: "string", description: "Optional text to filter events by title, location or notes." },
    },
    additionalProperties: false,
  },
  async execute(args, ctx) {
    if (!calendarConfigured()) return { data: NOT_CONNECTED };
    const tz = ctx.timeZone;
    const from = typeof args.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.from) ? args.from : todayIn(tz);
    const days = Math.min(90, Math.max(1, Math.round(Number(args.days) || 7)));
    const events = await listEvents(dayStart(from, tz), dayStart(addDays(from, days), tz), tz);
    const q = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
    const hits = q
      ? events.filter((e) => [e.title, e.location, e.notes].some((v) => v?.toLowerCase().includes(q)))
      : events;
    return {
      data: {
        range: { from, to: addDays(from, days - 1), time_zone: tz },
        calendars: await listCalendarNames(),
        count: hits.length,
        events: hits.slice(0, 100).map((e) => {
          const f = formatEvent(e, tz);
          return { title: f.title, when: f.when, calendar: f.calendar, location: f.location, notes: f.notes };
        }),
      },
    };
  },
};

export const createCalendarEventTool: JarvisTool = {
  name: "create_calendar_event",
  statusText: "Adding to your calendar",
  description:
    "Add an event to the user's Apple (iCloud) calendar. Only use it when the user asks you to add/plan something " +
    "in their calendar. If the day or time is unclear, ask first instead of guessing. After adding, confirm title, " +
    "day, time and calendar in one short line.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string" },
      start: {
        type: "string",
        description: "Local time in the user's time zone, 'YYYY-MM-DDTHH:mm'. For an all-day event just 'YYYY-MM-DD'.",
      },
      end: { type: "string", description: "Optional, same format as start. Default: 1 hour after start (or one day)." },
      all_day: { type: "boolean" },
      location: { type: "string" },
      notes: { type: "string" },
      calendar: { type: "string", description: "Optional calendar name. Default: the user's default calendar." },
    },
    required: ["title", "start"],
    additionalProperties: false,
  },
  async execute(args, ctx) {
    if (!calendarConfigured()) return { data: NOT_CONNECTED };
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const title = str(args.title);
    const start = str(args.start);
    if (!title || !start) return { data: { error: "title and start are required." } };
    const event = await createEvent(
      {
        title,
        start,
        end: str(args.end),
        allDay: typeof args.all_day === "boolean" ? args.all_day : undefined,
        location: str(args.location),
        notes: str(args.notes),
        calendar: str(args.calendar),
      },
      ctx.timeZone,
    );
    const f = formatEvent(event, ctx.timeZone);
    return { data: { created: true, title: f.title, when: f.when, calendar: f.calendar, location: f.location } };
  },
};
