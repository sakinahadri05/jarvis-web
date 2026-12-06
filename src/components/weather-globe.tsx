"use client";

import Globe, { type GlobeMethods } from "react-globe.gl";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { ShaderMaterial } from "three";
import { createEarthMaterial, sunPosition } from "./earth-material";
import { formatCoords, weatherIcon } from "./weather-icons";

// Full-screen "Earth" view: a 3D globe with real day/night, click or search any place,
// and see its weather. Loaded lazily from the weather widget (three.js is big).

type Coords = { lat: number; lon: number };
type Selection = Coords & { name?: string };
type Place = { name: string; region?: string; country?: string; lat: number; lon: number };
type Favorite = { name: string; lat: number; lon: number };

type Detail = {
  location: string;
  named: boolean;
  lat: number;
  lon: number;
  timeZone: string;
  utcOffsetSeconds: number;
  temperature: number;
  feelsLike: number;
  min: number;
  max: number;
  humidity: number;
  windSpeed: number;
  condition: string;
  code: number;
  isDay: boolean;
  sunrise?: string;
  sunset?: string;
  hourly: { time: string; temperature: number; code: number; isDay: boolean; precipitation: number }[];
  daily: { date: string; min: number; max: number; code: number; precipitation: number }[];
};

const ACCENT = "#22d3ee";
const FAV_KEY = "jarvis.weatherFavorites";
const MAX_FAVORITES = 5;

function loadFavorites(): Favorite[] {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((f) => typeof f?.name === "string" && Number.isFinite(f?.lat) && Number.isFinite(f?.lon)).slice(0, MAX_FAVORITES) : [];
  } catch {
    return [];
  }
}

export default function WeatherGlobe({ home, onClose }: { home?: Coords; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const stageRef = useRef<HTMLDivElement>(null);

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [reduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [material] = useState<ShaderMaterial>(() => createEarthMaterial());
  const [selected, setSelected] = useState<Selection | null>(home ?? null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(home));
  const [favorites, setFavorites] = useState<Favorite[]>(() => loadFavorites());

  /* ---------- layout, keyboard, scroll lock ---------- */

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.round(width), height: Math.round(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    searchRef.current?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !dialogRef.current) return;
    const items = [
      ...dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  /* ---------- globe: sun, rotation, camera ---------- */

  useEffect(() => {
    const id = setInterval(() => material.uniforms.sunPosition.value.set(...sunPosition()), 60_000);
    return () => {
      clearInterval(id);
      material.dispose();
    };
  }, [material]);

  // The globe turns slowly on its own while idle. Any interaction or a picked place stops it,
  // so the pin stays in view; after a minute without interaction it starts turning again.
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pauseRotation = useCallback(() => {
    const g = globeRef.current;
    if (!g) return;
    g.controls().autoRotate = false;
    clearTimeout(idleTimer.current);
    if (!reduced) idleTimer.current = setTimeout(() => (g.controls().autoRotate = true), 60_000);
  }, [reduced]);
  useEffect(() => () => clearTimeout(idleTimer.current), []);

  const onGlobeReady = useCallback(() => {
    const g = globeRef.current;
    if (!g) return;
    const controls = g.controls();
    controls.autoRotateSpeed = 0.35;
    controls.enableDamping = true;
    controls.addEventListener("start", pauseRotation);
    const start = home ?? { lat: 25, lon: sunPosition()[0] };
    g.pointOfView({ lat: start.lat, lng: start.lon, altitude: 3.6 }, 0);
    g.pointOfView({ lat: start.lat, lng: start.lon, altitude: home ? 1.9 : 2.4 }, reduced ? 0 : 2200);
    if (home) pauseRotation();
    else controls.autoRotate = !reduced;
    setReady(true);
  }, [home, reduced, pauseRotation]);

  const flyTo = useCallback(
    (c: Coords) => {
      const g = globeRef.current;
      if (!g) return;
      pauseRotation();
      const altitude = Math.min(Math.max(g.pointOfView().altitude, 1.2), 1.9);
      g.pointOfView({ lat: c.lat, lng: c.lon, altitude }, reduced ? 0 : 1400);
    },
    [reduced, pauseRotation],
  );

  /* ---------- selection and weather ---------- */

  const select = useCallback(
    (s: Selection) => {
      setSelected(s);
      setLoading(true);
      setError(null);
      flyTo(s);
    },
    [flyTo],
  );

  useEffect(() => {
    if (!selected) return;
    const ctrl = new AbortController();
    const params = new URLSearchParams({ lat: selected.lat.toFixed(4), lon: selected.lon.toFixed(4) });
    if (selected.name) params.set("name", selected.name);
    fetch(`/api/weather/detail?${params}`, { signal: ctrl.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Weather unavailable.");
        setDetail(data as Detail);
        setError(null);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "No connection. Try again.");
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [selected]);

  function toggleFavorite() {
    if (!detail) return;
    const exists = favorites.some((f) => near(f, detail));
    const next = exists
      ? favorites.filter((f) => !near(f, detail))
      : [...favorites, { name: detail.location, lat: detail.lat, lon: detail.lon }].slice(-MAX_FAVORITES);
    setFavorites(next);
    localStorage.setItem(FAV_KEY, JSON.stringify(next));
  }

  /* ---------- globe layers ---------- */

  const pins = useMemo(() => {
    const list: (Coords & { kind: "selected" | "favorite"; name?: string })[] = favorites
      .filter((f) => !selected || !near(f, selected))
      .map((f) => ({ ...f, kind: "favorite" as const }));
    if (selected) list.push({ lat: selected.lat, lon: selected.lon, kind: "selected" });
    return list;
  }, [favorites, selected]);

  const rings = useMemo(() => (selected && !reduced ? [selected] : []), [selected, reduced]);

  const pinElement = useCallback(
    (d: object) => {
      const p = d as Coords & { kind: "selected" | "favorite"; name?: string };
      const el = document.createElement("div");
      if (p.kind === "selected") {
        el.className = "globe-pin";
      } else {
        el.className = "globe-fav";
        el.title = p.name ?? "";
        el.style.pointerEvents = "auto";
        el.style.cursor = "pointer";
        el.onclick = (ev) => {
          ev.stopPropagation();
          select({ lat: p.lat, lon: p.lon, name: p.name });
        };
      }
      return el;
    },
    [select],
  );

  const isFavorite = detail ? favorites.some((f) => near(f, detail)) : false;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Weather around the world"
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-50 flex flex-col bg-[#02050b] text-foreground"
    >
      {/* Top bar */}
      <div className="relative z-10 flex flex-wrap items-center gap-2 border-b border-white/5 bg-[#02050b]/80 px-3 py-2 backdrop-blur sm:px-5">
        <span className="hud-label mr-2 hidden sm:inline">Weather · Earth</span>
        <PlaceSearch inputRef={searchRef} onPick={(p) => select({ lat: p.lat, lon: p.lon, name: placeLabel(p) })} />
        <button
          onClick={() => home && select({ ...home })}
          disabled={!home}
          title={home ? "Back to your location" : "Your location is not available"}
          className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-40"
        >
          ◎ My location
        </button>
        <button
          onClick={onClose}
          aria-label="Close"
          className="ml-auto rounded-lg border border-white/10 px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
        >
          ✕ <span className="hidden sm:inline">Close</span>
        </button>
        {favorites.length > 0 && (
          <div className="flex w-full flex-wrap gap-1.5">
            {favorites.map((f) => (
              <button
                key={`${f.lat},${f.lon}`}
                onClick={() => select({ lat: f.lat, lon: f.lon, name: f.name })}
                className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs text-muted transition-colors hover:border-accent/40 hover:text-foreground"
              >
                ★ {f.name.split(",")[0]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Globe */}
        <div ref={stageRef} className="relative h-[46vh] shrink-0 overflow-hidden md:h-auto md:flex-1">
          {size.width > 0 && (
            <Globe
              ref={globeRef}
              width={size.width}
              height={size.height}
              backgroundColor="#02050b"
              backgroundImageUrl="/globe/night-sky.png"
              globeMaterial={material}
              showAtmosphere
              atmosphereColor={ACCENT}
              atmosphereAltitude={0.2}
              animateIn={false}
              onGlobeReady={onGlobeReady}
              onGlobeClick={({ lat, lng }) => select({ lat, lon: lng })}
              onZoom={(pov) => material.uniforms.globeRotation.value.set(pov.lng, pov.lat)}
              htmlElementsData={pins}
              htmlLat="lat"
              htmlLng="lon"
              htmlAltitude={0.005}
              htmlElement={pinElement}
              ringsData={rings}
              ringLat="lat"
              ringLng="lon"
              ringColor={() => (t: number) => `rgba(34, 211, 238, ${Math.max(0, 1 - t)})`}
              ringMaxRadius={3.5}
              ringPropagationSpeed={1.6}
              ringRepeatPeriod={1400}
            />
          )}
          {!ready && (
            <div className="absolute inset-0 grid place-items-center" aria-busy="true">
              <div className="flex flex-col items-center gap-3 text-sm text-muted">
                <div className="h-24 w-24 animate-pulse rounded-full border border-accent/30 shadow-[0_0_60px_rgba(34,211,238,0.25)]" />
                Loading Earth…
              </div>
            </div>
          )}
          {ready && !selected && (
            <p className="pointer-events-none absolute inset-x-0 bottom-4 text-center text-sm text-muted">
              Click anywhere on Earth or search a city.
            </p>
          )}
        </div>

        {/* Weather panel */}
        <aside className="min-h-0 flex-1 overflow-y-auto border-t border-white/5 bg-[#050a14]/90 p-4 md:w-[400px] md:flex-none md:border-l md:border-t-0 sm:p-5">
          <WeatherPanel
            selected={selected}
            detail={detail}
            loading={loading}
            error={error}
            isFavorite={isFavorite}
            canFavorite={isFavorite || favorites.length < MAX_FAVORITES}
            onToggleFavorite={toggleFavorite}
            onRetry={() => selected && select({ ...selected })}
          />
        </aside>
      </div>
    </div>
  );
}

/* ---------- search ---------- */

function PlaceSearch({
  inputRef,
  onPick,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  onPick: (p: Place) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[]>([]);
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/weather/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => {
          setResults(Array.isArray(d.results) ? d.results : []);
          setFailed(!Array.isArray(d.results));
          setActive(0);
        })
        .catch(() => !ctrl.signal.aborted && setFailed(true));
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query]);

  const shown = query.trim().length >= 2 ? results : [];

  function pick(p: Place) {
    onPick(p);
    setQuery("");
    setResults([]);
    setOpen(false);
  }

  return (
    <div className="relative min-w-0 flex-1 sm:max-w-sm">
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && shown[active]) {
            e.preventDefault();
            pick(shown[active]);
          }
        }}
        placeholder="Search a city…"
        aria-label="Search a city"
        role="combobox"
        aria-expanded={open && shown.length > 0}
        aria-controls="globe-search-results"
        className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-sm outline-none placeholder:text-muted focus:border-accent/50"
      />
      {open && query.trim().length >= 2 && (
        <ul
          id="globe-search-results"
          role="listbox"
          className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-white/10 bg-[#07101d] shadow-xl"
        >
          {failed ? (
            <li className="px-3 py-2 text-sm text-red-300">Search is unavailable.</li>
          ) : shown.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted">No places found.</li>
          ) : (
            shown.map((p, i) => (
              <li key={`${p.lat},${p.lon}`} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm ${
                    i === active ? "bg-accent/10 text-foreground" : "text-muted"
                  }`}
                >
                  <span className="truncate">
                    <span className="text-foreground">{p.name}</span>
                    {p.region && p.region !== p.name ? `, ${p.region}` : ""}
                  </span>
                  <span className="shrink-0 text-xs">{p.country}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/* ---------- weather panel ---------- */

function WeatherPanel({
  selected,
  detail,
  loading,
  error,
  isFavorite,
  canFavorite,
  onToggleFavorite,
  onRetry,
}: {
  selected: Selection | null;
  detail: Detail | null;
  loading: boolean;
  error: string | null;
  isFavorite: boolean;
  canFavorite: boolean;
  onToggleFavorite: () => void;
  onRetry: () => void;
}) {
  if (!selected) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-muted">
        <span className="text-3xl">🌍</span>
        Pick a place on the globe or search a city to see its weather.
      </div>
    );
  }
  if (error && !loading) {
    return (
      <div className="flex flex-col gap-3">
        <p className="font-mono text-xs text-muted">{formatCoords(selected.lat, selected.lon)}</p>
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>
        <button onClick={onRetry} className="self-start text-sm text-accent hover:underline">
          Try again
        </button>
      </div>
    );
  }
  if (!detail) return <PanelSkeleton />;

  const week = detail.daily;
  const lo = Math.min(...week.map((d) => d.min));
  const hi = Math.max(...week.map((d) => d.max));

  return (
    <div className={`flex flex-col gap-5 transition-opacity ${loading ? "opacity-40" : ""}`} aria-busy={loading}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold">{detail.location}</h2>
          <p className="mt-0.5 font-mono text-xs text-muted">{formatCoords(detail.lat, detail.lon)}</p>
          <LocalTime offset={detail.utcOffsetSeconds} zone={detail.timeZone} />
        </div>
        <button
          onClick={onToggleFavorite}
          disabled={!canFavorite}
          aria-pressed={isFavorite}
          title={isFavorite ? "Remove from favorites" : canFavorite ? "Add to favorites" : "Up to 5 favorites"}
          className={`shrink-0 rounded-lg border px-2.5 py-1 text-sm transition-colors disabled:opacity-40 ${
            isFavorite ? "border-accent/50 text-accent" : "border-white/10 text-muted hover:border-accent/40 hover:text-foreground"
          }`}
        >
          {isFavorite ? "★" : "☆"}
        </button>
      </header>

      <div className="flex items-center gap-4">
        <span className="text-5xl" aria-hidden="true">
          {weatherIcon(detail.code, detail.isDay)}
        </span>
        <div>
          <p className="glow-text text-5xl font-light tabular-nums text-accent">{detail.temperature}°</p>
          <p className="text-sm">{detail.condition}</p>
        </div>
        <div className="ml-auto text-right text-sm tabular-nums text-muted">
          <p>
            H {detail.max}° · L {detail.min}°
          </p>
          <p>Feels {detail.feelsLike}°</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4 md:grid-cols-2">
        <Stat label="Wind" value={`${detail.windSpeed} km/h`} />
        <Stat label="Humidity" value={`${detail.humidity}%`} />
        <Stat label="Sunrise" value={clock(detail.sunrise)} />
        <Stat label="Sunset" value={clock(detail.sunset)} />
      </dl>

      <section>
        <h3 className="hud-label">Next 24 hours</h3>
        <ol className="mt-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none] [mask-image:linear-gradient(to_right,black_85%,transparent)] [&::-webkit-scrollbar]:hidden">
          {detail.hourly.map((h, i) => (
            <li key={h.time} className="flex w-12 shrink-0 flex-col items-center gap-1 rounded-lg py-2 text-xs">
              <span className="text-muted">{i === 0 ? "Now" : clock(h.time)}</span>
              <span className="text-lg" aria-hidden="true">
                {weatherIcon(h.code, h.isDay)}
              </span>
              <span className="tabular-nums">{h.temperature}°</span>
              <span className={`tabular-nums ${h.precipitation >= 30 ? "text-accent" : "text-transparent"}`}>
                {h.precipitation}%
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section>
        <h3 className="hud-label">7 days</h3>
        <ol className="mt-2 flex flex-col">
          {week.map((d, i) => (
            <li key={d.date} className="grid grid-cols-[3.2rem_1.6rem_2.4rem_2rem_1fr_2rem] items-center gap-2 border-b border-white/5 py-2 text-sm last:border-0">
              <span>{i === 0 ? "Today" : weekday(d.date)}</span>
              <span aria-hidden="true">{weatherIcon(d.code)}</span>
              <span className={`text-xs tabular-nums ${d.precipitation >= 30 ? "text-accent" : "text-muted"}`}>
                {d.precipitation > 0 ? `${d.precipitation}%` : ""}
              </span>
              <span className="text-right tabular-nums text-muted">{d.min}°</span>
              <span className="relative h-1.5 rounded-full bg-white/5">
                <span
                  className="absolute inset-y-0 rounded-full bg-gradient-to-r from-sky-400 to-accent"
                  style={{
                    left: `${((d.min - lo) / Math.max(1, hi - lo)) * 100}%`,
                    right: `${100 - ((d.max - lo) / Math.max(1, hi - lo)) * 100}%`,
                  }}
                />
              </span>
              <span className="tabular-nums">{d.max}°</span>
            </li>
          ))}
        </ol>
      </section>
      <p className="text-xs text-muted">Weather: Open-Meteo · Places: OpenStreetMap</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

/** Live local time at the place, from its UTC offset. */
function LocalTime({ offset, zone }: { offset: number; zone: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  const local = new Date(now + offset * 1000);
  const text = local.toLocaleString("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const h = offset / 3600;
  const utc = `UTC${h >= 0 ? "+" : "−"}${Math.floor(Math.abs(h))}${Math.abs(h) % 1 ? `:${String(Math.round((Math.abs(h) % 1) * 60)).padStart(2, "0")}` : ""}`;
  return (
    <p className="mt-1 text-sm">
      <span className="tabular-nums">{text}</span>
      <span className="text-muted"> · local time · {zone && !/^GMT$|^UTC$/.test(zone) ? zone.replaceAll("_", " ") : utc}</span>
    </p>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="h-6 w-40 animate-pulse rounded bg-white/5" />
      <div className="h-4 w-56 animate-pulse rounded bg-white/5" />
      <div className="h-16 w-48 animate-pulse rounded bg-white/5" />
      <div className="h-24 animate-pulse rounded bg-white/5" />
      <div className="h-48 animate-pulse rounded bg-white/5" />
    </div>
  );
}

/* ---------- helpers ---------- */

function near(a: Coords, b: Coords) {
  return Math.abs(a.lat - b.lat) < 0.05 && Math.abs(a.lon - b.lon) < 0.05;
}

function placeLabel(p: Place) {
  return p.country ? `${p.name}, ${p.country}` : p.name;
}

/** "2026-12-06T07:42" (already local time at the place) -> "07:42" */
function clock(iso?: string) {
  return iso ? iso.slice(11, 16) : "–";
}

function weekday(date: string) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
}
