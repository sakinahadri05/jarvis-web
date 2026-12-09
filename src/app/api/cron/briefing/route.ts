import { checkCron } from "@/lib/cron";
import { adminClient, ownerId } from "@/lib/supabase/admin";
import { briefingTimeZone, ensureBriefing } from "@/lib/jarvis/briefing";

// Writes the morning briefing every day (Vercel Cron, see vercel.json), so it is ready
// when the user opens Jarvis. Needs CRON_SECRET and SUPABASE_SERVICE_ROLE_KEY.
export const maxDuration = 120;

export async function GET(request: Request) {
  const denied = checkCron(request);
  if (denied) return denied;
  const admin = adminClient();
  if (!admin) return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set." }, { status: 500 });
  const userId = await ownerId(admin);
  if (!userId) return Response.json({ ok: true, skipped: "No user found." });
  try {
    const b = await ensureBriefing(admin, userId, briefingTimeZone());
    return Response.json({ ok: true, day: b.day, conversationId: b.conversationId });
  } catch (err) {
    console.error("[cron:briefing]", err);
    return Response.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
