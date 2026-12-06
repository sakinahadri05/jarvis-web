"use client";

import { useEffect, useState } from "react";

export type Coords = { lat: number; lon: number };
export type LocationState = { status: "pending" | "ready"; coords?: Coords };

/** Asks the browser for the location once. Falls back to no coords (default city). */
export function useLocation(): LocationState {
  const [state, setState] = useState<LocationState>({ status: "pending" });

  useEffect(() => {
    let settled = false;
    const finish = (coords?: Coords) => {
      if (settled) return;
      settled = true;
      setState({ status: "ready", coords });
    };
    // Don't wait forever if the user ignores the permission prompt.
    const timer = setTimeout(() => finish(), 8000);
    if (!("geolocation" in navigator)) {
      clearTimeout(timer);
      const t = setTimeout(() => finish(), 0);
      return () => clearTimeout(t);
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer);
        finish({
          lat: Math.round(pos.coords.latitude * 100) / 100,
          lon: Math.round(pos.coords.longitude * 100) / 100,
        });
      },
      () => {
        clearTimeout(timer);
        finish();
      },
      { maximumAge: 10 * 60 * 1000, timeout: 7000 },
    );
    return () => clearTimeout(timer);
  }, []);

  return state;
}
