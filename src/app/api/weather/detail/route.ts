import { getUser } from "@/lib/supabase/server";
import {
  formatCoords,
  getWeatherDetail,
  isValidCoords,
  reverseGeocode,
  WeatherError,
} from "@/lib/weather";

// Detailed weather (now, 24 h, 7 days) for any point on the globe.
// GET ?lat=..&lon=..[&name=..]  Without a name the place is looked up (reverse geocoding).
export async function GET(request: Request) {
  const { user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const coords = { lat: Number(params.get("lat")), lon: Number(params.get("lon")) };
  if (!params.get("lat") || !params.get("lon") || !isValidCoords(coords)) {
    return Response.json({ error: "Invalid coordinates." }, { status: 400 });
  }
  const given = params.get("name")?.trim().slice(0, 120);

  try {
    const [name, detail] = await Promise.all([
      given ? Promise.resolve(given) : reverseGeocode(coords),
      getWeatherDetail(coords, ""),
    ]);
    return Response.json(
      { ...detail, location: name ?? formatCoords(coords), named: Boolean(name) },
      { headers: { "Cache-Control": "private, max-age=300" } },
    );
  } catch (err) {
    const message = err instanceof WeatherError ? err.message : "Weather is unavailable right now.";
    if (!(err instanceof WeatherError)) console.error("[weather/detail]", err);
    return Response.json({ error: message }, { status: 502 });
  }
}
