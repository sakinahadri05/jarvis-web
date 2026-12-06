import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_URL } from "@/lib/env";

/**
 * Supabase client with the service-role key, for background jobs without a logged-in user (cron).
 * It bypasses RLS, so always filter by user_id. Never import this into client code.
 */
export function adminClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !SUPABASE_URL) return null;
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** The owner of this single-user app: JARVIS_USER_ID, or whoever sent the latest school data. */
export async function ownerId(admin: SupabaseClient): Promise<string | null> {
  const fromEnv = process.env.JARVIS_USER_ID?.trim();
  if (fromEnv) return fromEnv;
  const { data } = await admin
    .from("moodle_snapshots")
    .select("user_id")
    .order("received_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.user_id as string | undefined) ?? null;
}
