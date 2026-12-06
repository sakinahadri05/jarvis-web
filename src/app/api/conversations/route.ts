import { getUser } from "@/lib/supabase/server";
import { deleteConversations } from "@/lib/jarvis/conversations";

// Deletes ALL conversations of the logged-in user (with messages and images).
export async function DELETE() {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  try {
    const deleted = await deleteConversations(supabase, user.id, "all");
    return Response.json({ deleted });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Delete failed" }, { status: 500 });
  }
}
