import { getUser } from "@/lib/supabase/server";
import { IMAGE_BUCKET } from "@/lib/jarvis/images";

// Serves a generated image to its owner only (Storage RLS + path check).
export async function GET(_request: Request, ctx: RouteContext<"/api/images/[...path]">) {
  const { supabase, user } = await getUser();
  if (!user) return new Response("Not authenticated", { status: 401 });

  const { path } = await ctx.params;
  if (path.length !== 2 || path[0] !== user.id || !/^[\w-]+\.(png|jpg|webp)$/.test(path[1])) {
    return new Response("Not found", { status: 404 });
  }

  const { data, error } = await supabase.storage.from(IMAGE_BUCKET).download(path.join("/"));
  if (error || !data) return new Response("Not found", { status: 404 });

  return new Response(data, {
    headers: {
      "Content-Type": data.type || "image/png",
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
