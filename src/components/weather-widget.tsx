"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useTransition } from "react";
import type { LocationState } from "./use-location";
import { weatherIcon } from "./weather-icons";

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
  }, [location.status, location.coords]);

  return (
    <div className="rail-row">
      {error ? (
        <p className="text-sm text-danger">{error}</p>
      ) : !report ? (
        <div className="h-10 animate-pulse rounded-md bg-fill" aria-busy="true" />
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
          title="Open the world weather globe"
          className={`group -m-1.5 flex cursor-pointer items-center gap-3 rounded-lg p-1.5 transition-colors hover:bg-fill focus-visible:outline-2 focus-visible:outline-accent ${loading || opening ? "opacity-50" : ""}`}
        >
          <span className="w-7 text-center text-xl" aria-hidden>
            {weatherIcon(report.code, report.isDay)}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm">
              <span className="font-medium tabular-nums">{report.temperature}°</span>{" "}
              <span className="text-muted">{report.condition}</span>
            </span>
            <span className="block truncate text-xs text-muted">
              H {report.max}° · L {report.min}° · {report.location}
            </span>
          </span>
          <span className="shrink-0 text-xs text-muted opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
            {opening ? "…" : "Globe"}
          </span>
        </div>
      )}
      {globeOpen && <WeatherGlobe home={location.coords} onClose={closeGlobe} />}
    </div>
  );
}
