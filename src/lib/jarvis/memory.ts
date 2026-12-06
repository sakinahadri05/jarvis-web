import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// Long-term memory: short facts about the user, loaded into every chat.

export const MAX_MEMORIES = 200;
export const MAX_MEMORY_LENGTH = 500;

export type Memory = { id: string; content: string; created_at: string };

export async function loadMemories(supabase: SupabaseClient): Promise<Memory[]> {
  const { data } = await supabase
    .from("memories")
    .select("id, content, created_at")
    .order("created_at", { ascending: true })
    .limit(MAX_MEMORIES);
  return (data ?? []) as Memory[];
}

/** Formats memories for the system prompt. Short ids let the model update or forget them. */
export function memoriesForPrompt(memories: Memory[], timeZone: string): string {
  if (memories.length === 0) {
    return "What you remember about the user: nothing yet.";
  }
  const lines = memories.map((m) => {
    const date = new Date(m.created_at).toLocaleDateString("en-GB", {
      timeZone,
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return `- [${m.id.slice(0, 8)}] (${date}) ${m.content}`;
  });
  return [
    "What you remember about the user (long-term memory, oldest first; dates = when you learned it):",
    ...lines,
  ].join("\n");
}

/** Finds a memory by its full id or the 8-character short id shown in the prompt. */
export async function findMemoryId(supabase: SupabaseClient, idOrPrefix: string) {
  const key = idOrPrefix.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!/^[0-9a-f-]{8,36}$/.test(key)) return null;
  const memories = await loadMemories(supabase);
  const hit = memories.find((m) => m.id === key || m.id.startsWith(key));
  return hit?.id ?? null;
}
