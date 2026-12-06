import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { IMAGE_BUCKET } from "./images";

const IMAGE_LINK = /\/api\/images\/([0-9a-f-]{36})\/([\w-]+\.(?:png|jpg|webp))/g;

/**
 * Permanently deletes conversations (messages cascade) and the generated images
 * they contain. Returns how many conversations were deleted.
 */
export async function deleteConversations(
  supabase: SupabaseClient,
  userId: string,
  ids: string[] | "all",
): Promise<number> {
  let query = supabase.from("conversations").select("id");
  if (ids !== "all") query = query.in("id", ids);
  const { data: convs, error } = await query;
  if (error) throw new Error("Could not load conversations.");
  const convIds = (convs ?? []).map((c) => c.id as string);
  if (convIds.length === 0) return 0;

  // Collect this user's images referenced in those chats.
  const { data: msgs } = await supabase
    .from("messages")
    .select("content")
    .in("conversation_id", convIds)
    .eq("role", "assistant")
    .like("content", "%/api/images/%");
  const paths = new Set<string>();
  for (const m of msgs ?? []) {
    for (const match of (m.content as string).matchAll(IMAGE_LINK)) {
      if (match[1] === userId) paths.add(`${match[1]}/${match[2]}`);
    }
  }
  if (paths.size > 0) {
    const { error: storageError } = await supabase.storage.from(IMAGE_BUCKET).remove([...paths]);
    if (storageError) console.error("[delete] image cleanup failed", storageError.message);
  }

  const { error: deleteError } = await supabase.from("conversations").delete().in("id", convIds);
  if (deleteError) throw new Error("Could not delete conversations.");
  return convIds.length;
}
