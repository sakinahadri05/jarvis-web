import { getUser } from "@/lib/supabase/server";
import { resolveTimeZone } from "@/lib/jarvis/persona";
import {
  addDays,
  CalendarError,
  calendarConfigured,
  dayStart,
  formatEvent,
  listEvents,
  todayIn,
} from "@/lib/jarvis/calendar";

// Upcoming Apple Calendar events for the dashboard widget: today + the next `days` days.
export async function GET(request: Request) {
  const { user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (!calendarConfigured()) return Response.json({ configured: false });

  const params = new URL(request.url).searchParams;
  const tz = resolveTimeZone(params.get("tz") ?? undefined);
  const days = Math.min(14, Math.max(1, Number(params.get("days")) || 3));
  const today = todayIn(tz);
  try {
    const events = await listEvents(dayStart(today, tz), dayStart(addDays(today, days), tz), tz);
    return Response.json(
      { configured: true, today, timeZone: tz, events: events.map((e) => formatEvent(e, tz)) },
      { headers: { "Cache-Control": "private, max-age=120" } },
    );
  } catch (err) {
    if (!(err instanceof CalendarError)) console.error("[calendar]", err);
    const message = err instanceof CalendarError ? err.message : "Calendar is unavailable right now.";
    return Response.json({ configured: true, error: message }, { status: 502 });
  }
}
