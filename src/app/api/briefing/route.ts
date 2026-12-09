import { getUser } from "@/lib/supabase/server";
import { resolveTimeZone } from "@/lib/jarvis/persona";
import { ensureBriefing, getBriefing } from "@/lib/jarvis/briefing";
import { todayIn } from "@/lib/jarvis/calendar";

export const maxDuration = 120;

// GET ?tz=..  -> today's briefing or null (never generates).
export async function GET(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const tz = resolveTimeZone(new URL(request.url).searchParams.get("tz") ?? undefined);
  const briefing = await getBriefing(supabase, user.id, todayIn(tz));
  return Response.json({ briefing }, { headers: { "Cache-Control": "no-store" } });
}

// POST { tz, force? } -> creates today's briefing if missing (or a fresh one with force).
export async function POST(request: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { tz?: unknown; force?: unknown };
  const tz = resolveTimeZone(typeof body.tz === "string" ? body.tz : undefined);
  try {
    const briefing = await ensureBriefing(supabase, user.id, tz, { force: body.force === true });
    return Response.json({ briefing });
  } catch (err) {
    console.error("[briefing]", err);
    return Response.json({ error: "Could not prepare the briefing." }, { status: 500 });
  }
}
