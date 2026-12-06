import type { SupabaseClient } from "@supabase/supabase-js";
import type { Coords } from "@/lib/weather";

/** Information about the current request that tools may use. */
export type ToolContext = {
  userId: string;
  coords?: Coords;
  /** The user's IANA time zone (from the browser), already validated. */
  timeZone: string;
  /** Supabase client acting as the logged-in user (RLS applies). */
  supabase: SupabaseClient;
};

/** What a tool returns: data for the model, plus optional Markdown shown directly to the user. */
export type ToolResult = {
  data: unknown;
  display?: string;
};

/** A tool Jarvis can call (OpenAI/OpenRouter function-calling format). */
export type JarvisTool = {
  name: string;
  /** Short status text shown in the UI while the tool runs. */
  statusText: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
};
