import { getUser } from "@/lib/supabase/server";
import { searchPlaces, WeatherError } from "@/lib/weather";

// City suggestions for the globe search field. GET ?q=..
export async function GET(request: Request) {
  const { user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 80);
  try {
    return Response.json(
      { results: await searchPlaces(q) },
      { headers: { "Cache-Control": "private, max-age=3600" } },
    );
  } catch (err) {
    const message = err instanceof WeatherError ? err.message : "Search is unavailable right now.";
    if (!(err instanceof WeatherError)) console.error("[weather/search]", err);
    return Response.json({ error: message }, { status: 502 });
  }
}
