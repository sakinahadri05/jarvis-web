"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useTransition } from "react";
import type { LocationState } from "./use-location";

type Report = {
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
};

async function fetchWeather(coords?: { lat: number; lon: number }): Promise<Report> {
  const params = new URLSearchParams();
  if (coords) {
    params.set("lat", String(coords.lat));
    params.set("lon", String(coords.lon));
  }
  const res = await fetch(`/api/weather?${params}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Weather unavailable");
  return data as Report;
}

// The globe view pulls in three.js, so it only loads when the widget is clicked.
const WeatherGlobe = dynamic(() => import("./weather-globe"), { ssr: false });

export function WeatherWidget({ location }: { location: LocationState }) {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [globeOpen, setGlobeOpen] = useState(false);
  const [opening, startOpening] = useTransition();
  const triggerRef = useRef<HTMLDivElement>(null);

  function openGlobe() {
    startOpening(() => setGlobeOpen(true));
  }

  function closeGlobe() {
    setGlobeOpen(false);
    triggerRef.current?.focus();
  }

  useEffect(() => {
    if (location.status !== "ready") return;
    let cancelled = false;
    fetchWeather(location.coords)
      .then((r) => {
        if (cancelled) return;
        setReport(r);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Weather unavailable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [location.status, location.coords, refreshKey]);

  function refresh() {
    setLoading(true);
    setRefreshKey((k) => k + 1);
  }

  return (
    <section className="hud-panel p-4">
      <div className="flex items-center justify-between">
        <h2 className="hud-label">Weather</h2>
        <button
          onClick={refresh}
          disabled={loading || location.status !== "ready"}
          className="text-xs text-muted transition-colors hover:text-accent disabled:opacity-40"
          aria-label="Refresh weather"
        >
          Refresh
        </button>
      </div>

      {error ? (
        <p className="mt-3 text-sm text-red-400">{error}</p>
      ) : !report ? (
        <div className="mt-3 space-y-2" aria-busy="true">
          <div className="h-9 w-24 animate-pulse rounded bg-white/5" />
          <div className="h-4 w-36 animate-pulse rounded bg-white/5" />
        </div>
      ) : (
        <div
          ref={triggerRef}
          role="button"
          tabIndex={0}
          onClick={() => !opening && openGlobe()}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !opening) {
              e.preventDefault();
              openGlobe();
            }
          }}
          aria-disabled={opening}
          aria-label={`Weather: ${report.temperature}°, ${report.condition}. Open the world weather globe`}
          className={`group mt-2 block w-full cursor-pointer rounded-lg text-left transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${loading || opening ? "opacity-50" : ""}`}
        >
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="glow-text text-4xl font-light tabular-nums text-accent">
                {report.temperature}°
              </p>
              <p className="mt-1 text-sm">{report.condition}</p>
            </div>
            <div className="text-right text-sm tabular-nums text-muted">
              <p>
                H {report.max}° · L {report.min}°
              </p>
              <p>Feels {report.feelsLike}°</p>
            </div>
          </div>
          <div className="mt-3 flex justify-between border-t border-white/5 pt-3 text-xs text-muted">
            <span className="truncate">{report.location}</span>
            <span className="shrink-0 tabular-nums">
              {report.windSpeed} km/h · {report.humidity}%
            </span>
          </div>
          <p className="mt-2 text-xs text-muted transition-colors group-hover:text-accent">
            {opening ? "Opening Earth…" : "🌍 Explore the world →"}
          </p>
        </div>
      )}
      {globeOpen && <WeatherGlobe home={location.coords} onClose={closeGlobe} />}
    </section>
  );
}
