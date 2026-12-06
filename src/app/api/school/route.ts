import { getUser } from "@/lib/supabase/server";
import { loadSchool } from "@/lib/jarvis/school";

// All school data (Lehre + BM), normalized, for the School page and the dashboard widget.
export async function GET() {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  return Response.json(await loadSchool(supabase), { headers: { "Cache-Control": "no-store" } });
}
