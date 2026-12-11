"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarIcon } from "./icons";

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

  if (!data) return <div className="rail-row"><div className="h-10 animate-pulse rounded-md bg-fill" aria-busy="true" /></div>;

  return (
    <div className="rail-row flex gap-3">
      <span className="grid w-7 shrink-0 place-items-start justify-center pt-0.5 text-muted" aria-hidden>
        <CalendarIcon className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        {!data.configured ? (
          <p className="text-sm text-muted">
            Calendar not connected.{" "}
            <Link href="/connections" className="text-accent hover:underline">
              Set up
            </Link>
          </p>
        ) : "error" in data && data.error ? (
          <p className="text-sm text-danger">{data.error}</p>
        ) : "events" in data ? (
          <Agenda today={data.today} tz={data.timeZone} events={data.events} />
        ) : null}
      </div>
    </div>
  );
}

function Agenda({ today, tz, events }: { today: string; tz: string; events: CalEvent[] }) {
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
  // School exams and submissions already have their own row; the "Schule (Saki)" calendar only mirrors them.
  const own = events.filter((e) => !/^Schule \((Saki|Jarvis)\)$/.test(e.calendar));
  const on = (day: string) =>
    own.filter((e) =>
      e.allDay ? e.start <= day && day < e.end : dayOf(e.start) <= day && day <= dayOf(new Date(Date.parse(e.end) - 1).toISOString()),
    );
  const [now] = useState(() => Date.now());
  const todays = on(today).filter((e) => e.allDay || Date.parse(e.end) >= now);
  const next = todays.length ? { label: "Today", list: todays } : nextDay();

  function nextDay() {
    for (let i = 1; i < DAYS; i++) {
      const list = on(addDays(today, i));
      if (list.length) return { label: label(addDays(today, i), i), list };
    }
    return null;
  }

  if (!next) return <p className="text-sm text-muted">Nothing planned for the next days.</p>;
  return (
    <div>
      {next.label !== "Today" && <p className="text-sm text-muted">Nothing left today.</p>}
      <p className="text-xs text-muted">{next.label}</p>
      <ul className="mt-0.5 space-y-0.5">
        {next.list.slice(0, 3).map((e, j) => (
          <li key={j} className="flex gap-2 text-sm" title={[e.title, e.location, e.calendar].filter(Boolean).join(" · ")}>
            <span className="w-12 shrink-0 whitespace-nowrap tabular-nums text-muted">{e.allDay ? "All day" : time(e.start, tz)}</span>
            <span className="min-w-0 truncate">{e.title}</span>
          </li>
        ))}
        {next.list.length > 3 && <li className="text-xs text-muted">+{next.list.length - 3} more</li>}
      </ul>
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
