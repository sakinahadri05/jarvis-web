import { getUser } from "@/lib/supabase/server";
import { deleteConversations } from "@/lib/jarvis/conversations";

// Deletes one conversation, its messages and its generated images.
export async function DELETE(_request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return Response.json({ error: "Invalid id" }, { status: 400 });

  try {
    const deleted = await deleteConversations(supabase, user.id, [id]);
    if (deleted === 0) return Response.json({ error: "Conversation not found" }, { status: 404 });
    return Response.json({ deleted });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Delete failed" }, { status: 500 });
  }
}
