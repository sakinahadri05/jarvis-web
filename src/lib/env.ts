// Public values (safe for the browser). Everything else stays server-only.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** False while .env.local is missing or still has the template placeholders. */
export const SUPABASE_CONFIGURED =
  /^https:\/\/.+/.test(SUPABASE_URL) &&
  !SUPABASE_URL.includes("your-project-ref") &&
  SUPABASE_ANON_KEY.length > 20 &&
  !SUPABASE_ANON_KEY.startsWith("your-");
