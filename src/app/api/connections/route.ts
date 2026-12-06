import { getUser } from "@/lib/supabase/server";
import { SOURCES, loadSchool } from "@/lib/jarvis/school";

// Status of the school bridges (Moodle + Teams) for the Connections page.
export async function GET() {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const [{ data: keys }, school] = await Promise.all([
    supabase.from("ingest_keys").select("source, created_at, last_used_at"),
    loadSchool(supabase),
  ]);

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sources = Object.fromEntries(
    SOURCES.map((source) => {
      const s = school.sources[source];
      const tasks = school.tasks.filter((t) => t.source === source);
      return [
        source,
        {
          key: keys?.find((k) => k.source === source) ?? null,
          snapshot: s && {
            data_as_of: s.dataAsOf,
            received_at: s.receivedAt,
            status: s.lastRunStatus,
            failed: s.lastRunFailed,
            counts: {
              open: tasks.filter((t) => t.state === "open").length,
              overdue: tasks.filter((t) => t.state === "overdue").length,
              done: tasks.filter((t) => t.state === "done").length,
            },
            exams: school.exams.filter((e) => e.source === source).map((e) => ({ id: e.id, date: e.date })),
          },
        },
      ];
    }),
  );

  return Response.json(
    {
      sources,
      // Public values the scheduled tasks need (the anon/publishable key is public by design).
      endpoints: {
        moodle: `${base}/rest/v1/rpc/ingest_moodle_snapshot`,
        teams: `${base}/rest/v1/rpc/ingest_school_snapshot`,
      },
      origin: `${base}/rest/v1/`,
      publicKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
