import { checkCron } from "@/lib/cron";
import { adminClient, ownerId } from "@/lib/supabase/admin";
import { calendarConfigured } from "@/lib/jarvis/calendar";
import { syncSchoolCalendar } from "@/lib/jarvis/school-calendar";

// Daily background job, called by Vercel Cron (see vercel.json). Vercel sends
// "Authorization: Bearer <CRON_SECRET>" when the CRON_SECRET environment variable is set.
export const maxDuration = 120;

export async function GET(request: Request) {
  const denied = checkCron(request);
  if (denied) return denied;

  const admin = adminClient();
  if (!admin) return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set." }, { status: 500 });
  const userId = await ownerId(admin);
  if (!userId) return Response.json({ ok: true, skipped: "No school data yet." });

  const results: Record<string, unknown> = {};
  if (calendarConfigured()) {
    try {
      results.schoolCalendar = await syncSchoolCalendar(admin, userId);
    } catch (err) {
      console.error("[cron:schoolCalendar]", err);
      results.schoolCalendar = { error: err instanceof Error ? err.message : "failed" };
    }
  }
  return Response.json({ ok: true, ...results });
}
