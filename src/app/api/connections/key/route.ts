import { createHash, randomBytes } from "node:crypto";
import { getUser } from "@/lib/supabase/server";
import { SOURCES, type Source } from "@/lib/jarvis/school";

async function readSource(req: Request): Promise<Source | null> {
  const body = await req.json().catch(() => ({}));
  return SOURCES.includes(body?.source) ? (body.source as Source) : null;
}

// Creates (or replaces) the secret ingest key of one source (moodle | teams).
// The plain key is returned ONCE; only its SHA-256 hash is stored.
export async function POST(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const source = await readSource(req);
  if (!source) return Response.json({ error: "Unknown source." }, { status: 400 });

  const key = randomBytes(32).toString("hex");
  const key_hash = createHash("sha256").update(key, "utf8").digest("hex");

  const { error } = await supabase
    .from("ingest_keys")
    .upsert(
      { user_id: user.id, source, key_hash, created_at: new Date().toISOString(), last_used_at: null },
      { onConflict: "user_id,source" },
    );
  if (error) return Response.json({ error: "Could not create the key." }, { status: 500 });

  return Response.json({ key }, { headers: { "Cache-Control": "no-store" } });
}

// Revokes the key of one source: that scheduled task can no longer send data.
export async function DELETE(req: Request) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const source = await readSource(req);
  if (!source) return Response.json({ error: "Unknown source." }, { status: 400 });
  const { error } = await supabase.from("ingest_keys").delete().eq("user_id", user.id).eq("source", source);
  if (error) return Response.json({ error: "Could not revoke the key." }, { status: 500 });
  return Response.json({ ok: true });
}
