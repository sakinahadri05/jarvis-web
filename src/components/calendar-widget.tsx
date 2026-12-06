"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type CalEvent = { title: string; start: string; end: string; allDay: boolean; calendar: string; location?: string };
type Data = { configured: false } | { configured: true; today: string; timeZone: string; events: CalEvent[]; error?: undefined } | { configured: true; error: string };

const DAYS = 3;

/** Today and the next days from Apple Calendar, for the dashboard sidebar. */
export function CalendarWidget() {
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    let cancelled = false;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    fetch(`/api/calendar?days=${DAYS}&tz=${encodeURIComponent(tz)}`)
      .then((r) => r.json())
      .then((d: Data) => !cancelled && setData(d))
      .catch(() => !cancelled && setData({ configured: true, error: "Calendar unavailable." }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return <div className="hud-panel h-28 animate-pulse" aria-busy="true" />;

  return (
    <section className="hud-panel p-4">
      <h2 className="hud-label">Calendar</h2>
      {!data.configured ? (
        <p className="mt-2 text-sm text-muted">
          Apple Calendar is not connected.{" "}
          <Link href="/connections" className="text-accent hover:underline">
            Set it up
          </Link>
        </p>
      ) : "error" in data && data.error ? (
        <p className="mt-2 text-sm text-red-300">{data.error}</p>
      ) : "events" in data ? (
        <Days today={data.today} tz={data.timeZone} events={data.events} />
      ) : null}
    </section>
  );
}

function Days({ today, tz, events }: { today: string; tz: string; events: CalEvent[] }) {
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const [now] = useState(() => Date.now());
  return (
    <div className="mt-2 flex flex-col gap-3">
      {days.map((day, i) => {
        const list = events.filter((e) =>
          e.allDay ? e.start <= day && day < e.end : dayOf(e.start) <= day && day <= dayOf(new Date(Date.parse(e.end) - 1).toISOString()),
        );
        if (i > 0 && list.length === 0) return null;
        return (
          <div key={day}>
            <p className="text-xs uppercase tracking-wider text-muted">{label(day, i)}</p>
            {list.length === 0 ? (
              <p className="mt-1 text-sm text-muted">Nothing planned.</p>
            ) : (
              <ul className="mt-1 flex flex-col gap-1">
                {list.map((e, j) => {
                  const past = !e.allDay && Date.parse(e.end) < now;
                  return (
                    <li key={j} className={`flex gap-2 text-sm ${past ? "opacity-40" : ""}`}>
                      <span className="w-11 shrink-0 tabular-nums text-accent">{e.allDay ? "all day" : time(e.start, tz)}</span>
                      <span className="min-w-0 truncate" title={[e.title, e.location, e.calendar].filter(Boolean).join(" · ")}>
                        {e.title}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function label(day: string, i: number) {
  if (i === 0) return "Today";
  if (i === 1) return "Tomorrow";
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
}

function time(iso: string, tz: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
}
