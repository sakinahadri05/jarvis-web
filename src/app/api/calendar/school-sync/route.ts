import { getUser } from "@/lib/supabase/server";
import { CalendarError, calendarConfigured } from "@/lib/jarvis/calendar";
import { syncSchoolCalendar } from "@/lib/jarvis/school-calendar";

// Copies upcoming exams and submissions into the "Schule (Jarvis)" iCloud calendar.
export async function POST() {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (!calendarConfigured()) return Response.json({ error: "Apple Calendar is not connected." }, { status: 400 });
  try {
    return Response.json(await syncSchoolCalendar(supabase));
  } catch (err) {
    if (!(err instanceof CalendarError)) console.error("[school-sync]", err);
    const message = err instanceof CalendarError ? err.message : "Sync failed.";
    return Response.json({ error: message }, { status: 502 });
  }
}
