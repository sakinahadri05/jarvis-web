import { adminClient, ownerId } from "@/lib/supabase/admin";
import { calendarConfigured } from "@/lib/jarvis/calendar";
import { syncSchoolCalendar } from "@/lib/jarvis/school-calendar";

// Daily background job, called by Vercel Cron (see vercel.json). Vercel sends
// "Authorization: Bearer <CRON_SECRET>" when the CRON_SECRET environment variable is set.
// Later the morning briefing and other daily work go here too.
export const maxDuration = 120;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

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
