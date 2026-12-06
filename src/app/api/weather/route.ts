import { getUser } from "@/lib/supabase/server";
import { getWeather, WeatherError } from "@/lib/weather";

export async function GET(request: Request) {
  const { user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const lat = params.get("lat");
  const lon = params.get("lon");
  const city = params.get("city") ?? undefined;
  const coords = lat && lon ? { lat: Number(lat), lon: Number(lon) } : undefined;

  try {
    const report = await getWeather({ city, coords });
    return Response.json(report, { headers: { "Cache-Control": "private, max-age=300" } });
  } catch (err) {
    const message = err instanceof WeatherError ? err.message : "Weather is unavailable right now.";
    if (!(err instanceof WeatherError)) console.error("[weather]", err);
    return Response.json({ error: message }, { status: 502 });
  }
}
