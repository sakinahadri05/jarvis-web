import "server-only";

// Weather via Open-Meteo (free, no API key). https://open-meteo.com

export type Coords = { lat: number; lon: number };

export type WeatherReport = {
  location: string;
  temperature: number;
  feelsLike: number;
  min: number;
  max: number;
  humidity: number;
  windSpeed: number;
  condition: string;
  code: number;
  isDay: boolean;
  units: { temperature: "°C"; wind: "km/h" };
};

export class WeatherError extends Error {}

const DESCRIPTIONS: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Freezing fog",
  51: "Light drizzle",
  53: "Drizzle",
  55: "Heavy drizzle",
  56: "Freezing drizzle",
  57: "Heavy freezing drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  66: "Freezing rain",
  67: "Heavy freezing rain",
  71: "Light snow",
  73: "Snow",
  75: "Heavy snow",
  77: "Snow grains",
  80: "Light showers",
  81: "Showers",
  82: "Violent showers",
  85: "Snow showers",
  86: "Heavy snow showers",
  95: "Thunderstorm",
  96: "Thunderstorm with hail",
  99: "Thunderstorm with heavy hail",
};

export function describeWeatherCode(code: number): string {
  return DESCRIPTIONS[code] ?? "Unknown";
}

export function defaultCity(): string {
  return process.env.DEFAULT_CITY?.trim() || "Zurich";
}

async function geocode(city: string): Promise<Coords & { name: string }> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", city);
  url.searchParams.set("count", "1");
  url.searchParams.set("language", "en");
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new WeatherError(`Geocoding failed (${res.status})`);
  const data = (await res.json()) as {
    results?: { latitude: number; longitude: number; name: string; country?: string }[];
  };
  const hit = data.results?.[0];
  if (!hit) throw new WeatherError(`Could not find a place called "${city}"`);
  return {
    lat: hit.latitude,
    lon: hit.longitude,
    name: hit.country ? `${hit.name}, ${hit.country}` : hit.name,
  };
}

async function forecast(coords: Coords, location: string): Promise<WeatherReport> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(coords.lat));
  url.searchParams.set("longitude", String(coords.lon));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day",
  );
  url.searchParams.set("daily", "temperature_2m_max,temperature_2m_min");
  url.searchParams.set("forecast_days", "1");
  url.searchParams.set("timezone", "auto");

  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new WeatherError(`Weather service failed (${res.status})`);
  const d = (await res.json()) as {
    current: {
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m: number;
      wind_speed_10m: number;
      weather_code: number;
      is_day: number;
    };
    daily: { temperature_2m_max: number[]; temperature_2m_min: number[] };
  };

  return {
    location,
    temperature: Math.round(d.current.temperature_2m),
    feelsLike: Math.round(d.current.apparent_temperature),
    min: Math.round(d.daily.temperature_2m_min[0]),
    max: Math.round(d.daily.temperature_2m_max[0]),
    humidity: Math.round(d.current.relative_humidity_2m),
    windSpeed: Math.round(d.current.wind_speed_10m),
    condition: describeWeatherCode(d.current.weather_code),
    code: d.current.weather_code,
    isDay: d.current.is_day === 1,
    units: { temperature: "°C", wind: "km/h" },
  };
}

export function isValidCoords(c: unknown): c is Coords {
  if (!c || typeof c !== "object") return false;
  const { lat, lon } = c as Record<string, unknown>;
  return (
    typeof lat === "number" &&
    typeof lon === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

/**
 * Weather for, in order of priority: a named city, the given coordinates,
 * or the default city from the environment.
 */
export async function getWeather(opts: { city?: string; coords?: Coords }): Promise<WeatherReport> {
  const city = opts.city?.trim();
  if (city) {
    const place = await geocode(city);
    return forecast(place, place.name);
  }
  if (opts.coords && isValidCoords(opts.coords)) {
    return forecast(opts.coords, "Your location");
  }
  const place = await geocode(defaultCity());
  return forecast(place, place.name);
}

/* ---------- Detailed weather for the globe view ---------- */

export type HourForecast = { time: string; temperature: number; code: number; isDay: boolean; precipitation: number };
export type DayForecast = { date: string; min: number; max: number; code: number; precipitation: number };

export type WeatherDetail = WeatherReport & {
  lat: number;
  lon: number;
  /** IANA time zone of the place, e.g. "Asia/Tokyo". */
  timeZone: string;
  utcOffsetSeconds: number;
  sunrise?: string;
  sunset?: string;
  hourly: HourForecast[];
  daily: DayForecast[];
};

/** Current weather plus the next 24 hours and 7 days for any point on earth. */
export async function getWeatherDetail(coords: Coords, location: string): Promise<WeatherDetail> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", coords.lat.toFixed(4));
  url.searchParams.set("longitude", coords.lon.toFixed(4));
  url.searchParams.set(
    "current",
    "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day",
  );
  url.searchParams.set("hourly", "temperature_2m,weather_code,is_day,precipitation_probability");
  url.searchParams.set("forecast_hours", "24");
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
  );
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("timezone", "auto");

  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new WeatherError(`Weather service failed (${res.status})`);
  const d = (await res.json()) as {
    timezone: string;
    utc_offset_seconds: number;
    current: {
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m: number;
      wind_speed_10m: number;
      weather_code: number;
      is_day: number;
    };
    hourly: {
      time: string[];
      temperature_2m: number[];
      weather_code: number[];
      is_day: number[];
      precipitation_probability: (number | null)[];
    };
    daily: {
      time: string[];
      weather_code: number[];
      temperature_2m_max: number[];
      temperature_2m_min: number[];
      precipitation_probability_max: (number | null)[];
      sunrise: string[];
      sunset: string[];
    };
  };
  if (!d.current) throw new WeatherError("No weather data for this place.");

  return {
    location,
    lat: coords.lat,
    lon: coords.lon,
    timeZone: d.timezone,
    utcOffsetSeconds: d.utc_offset_seconds,
    temperature: Math.round(d.current.temperature_2m),
    feelsLike: Math.round(d.current.apparent_temperature),
    min: Math.round(d.daily.temperature_2m_min[0]),
    max: Math.round(d.daily.temperature_2m_max[0]),
    humidity: Math.round(d.current.relative_humidity_2m),
    windSpeed: Math.round(d.current.wind_speed_10m),
    condition: describeWeatherCode(d.current.weather_code),
    code: d.current.weather_code,
    isDay: d.current.is_day === 1,
    units: { temperature: "°C", wind: "km/h" },
    sunrise: d.daily.sunrise[0],
    sunset: d.daily.sunset[0],
    hourly: d.hourly.time.map((time, i) => ({
      time,
      temperature: Math.round(d.hourly.temperature_2m[i]),
      code: d.hourly.weather_code[i],
      isDay: d.hourly.is_day[i] === 1,
      precipitation: d.hourly.precipitation_probability[i] ?? 0,
    })),
    daily: d.daily.time.map((date, i) => ({
      date,
      min: Math.round(d.daily.temperature_2m_min[i]),
      max: Math.round(d.daily.temperature_2m_max[i]),
      code: d.daily.weather_code[i],
      precipitation: d.daily.precipitation_probability_max[i] ?? 0,
    })),
  };
}

export type Place = { name: string; region?: string; country?: string; lat: number; lon: number };

/** City search for the globe (Open-Meteo geocoding, up to 6 results). */
export async function searchPlaces(query: string): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", q);
  url.searchParams.set("count", "6");
  url.searchParams.set("language", "en");
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new WeatherError(`Search failed (${res.status})`);
  const data = (await res.json()) as {
    results?: { latitude: number; longitude: number; name: string; admin1?: string; country?: string }[];
  };
  return (data.results ?? []).map((r) => ({
    name: r.name,
    region: r.admin1,
    country: r.country,
    lat: r.latitude,
    lon: r.longitude,
  }));
}

// Reverse geocoding via OpenStreetMap Nominatim (free, no key). Its usage policy asks for an
// identifying User-Agent, at most one request per second and caching, so all three are done here.
const NOMINATIM_UA = "jarvis-web/0.1 (personal assistant, low volume)";
const reverseCache = new Map<string, string | null>();
let lastReverse = 0;

/** Place name for a point ("Kyoto, Japan"), or null for oceans and unknown places. */
export async function reverseGeocode(coords: Coords): Promise<string | null> {
  const key = `${coords.lat.toFixed(2)},${coords.lon.toFixed(2)}`;
  if (reverseCache.has(key)) return reverseCache.get(key)!;

  const wait = lastReverse + 1100 - Date.now();
  lastReverse = Math.max(Date.now(), lastReverse + 1100);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));

  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("lat", coords.lat.toFixed(4));
  url.searchParams.set("lon", coords.lon.toFixed(4));
  url.searchParams.set("zoom", "10");
  url.searchParams.set("accept-language", "en");
  let name: string | null = null;
  try {
    const res = await fetch(url, { headers: { "User-Agent": NOMINATIM_UA }, signal: AbortSignal.timeout(6000) });
    if (res.ok) {
      const d = (await res.json()) as {
        error?: string;
        name?: string;
        address?: Record<string, string | undefined>;
      };
      const a = d.address ?? {};
      const local = a.city ?? a.town ?? a.village ?? a.municipality ?? a.county ?? a.state_district ?? a.state ?? d.name;
      const country = a.country;
      name = local && country && local !== country ? `${local}, ${country}` : (local ?? country ?? null);
    }
  } catch {
    name = null;
  }
  if (reverseCache.size > 300) reverseCache.clear();
  reverseCache.set(key, name);
  return name;
}

/** "47.37° N, 8.54° E" */
export function formatCoords(c: Coords): string {
  const lat = `${Math.abs(c.lat).toFixed(2)}° ${c.lat >= 0 ? "N" : "S"}`;
  const lon = `${Math.abs(c.lon).toFixed(2)}° ${c.lon >= 0 ? "E" : "W"}`;
  return `${lat}, ${lon}`;
}
