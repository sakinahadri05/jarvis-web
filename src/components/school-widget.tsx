"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { autoSyncSchoolCalendar, daysUntil, fetchSchool, fmtDate, relDay, type SchoolData } from "./school-utils";

/** Small "what's next at school" panel for the dashboard sidebar. */
export function SchoolWidget() {
  const [data, setData] = useState<SchoolData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSchool()
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    // Keep the "Schule (Jarvis)" Apple calendar current (at most once an hour, silently).
    autoSyncSchoolCalendar().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return null;
  if (!data) return <div className="hud-panel h-28 animate-pulse" aria-busy="true" />;

  const connected = data.sources.moodle || data.sources.teams;
  const nextExam = data.exams.find((e) => !e.past && e.date);
  const pending = data.tasks.filter((t) => t.state !== "done");
  const overdue = pending.filter((t) => t.state === "overdue").length;
  const next = pending.filter((t) => t.due).slice(0, 3);

  return (
    <Link href="/school" className="hud-panel block p-4 transition-colors hover:border-accent/40">
      <div className="flex items-center justify-between">
        <span className="hud-label">School</span>
        <span className="text-xs text-muted">Open →</span>
      </div>
      {!connected ? (
        <p className="mt-2 text-sm text-muted">Not connected yet. Set it up under Connections.</p>
      ) : (
        <>
          {nextExam?.date && (
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-semibold text-accent tabular-nums">{daysUntil(nextExam.date)}</span>
              <span className="text-sm text-muted">
                days to <span className="text-foreground">{nextExam.id}</span> {nextExam.subject} ({fmtDate(nextExam.date)})
              </span>
            </div>
          )}
          <p className="mt-1 text-sm">
            {pending.length} open
            {overdue > 0 && <span className="text-red-300"> · {overdue} overdue</span>}
          </p>
          {next.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1 text-xs text-muted">
              {next.map((t) => (
                <li key={t.key} className="flex justify-between gap-2">
                  <span className="truncate">
                    {t.subject}: {t.title}
                  </span>
                  <span className={`shrink-0 ${t.state === "overdue" ? "text-red-300" : ""}`}>{relDay(t.due!)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Link>
  );
}
