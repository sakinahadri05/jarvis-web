"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { autoSyncSchoolCalendar, daysUntil, fetchSchool, relDay, type SchoolData } from "./school-utils";
import { SchoolIcon } from "./icons";

/** Small "what's next at school" panel for the dashboard sidebar. */
export function SchoolWidget() {
  const [data, setData] = useState<SchoolData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchSchool()
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    // Keep the "Schule (Saki)" Apple calendar current (at most once an hour, silently).
    autoSyncSchoolCalendar().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return null;
  if (!data)
    return (
      <div className="rail-row">
        <div className="h-10 animate-pulse rounded-md bg-fill" aria-busy="true" />
      </div>
    );

  const connected = data.sources.moodle || data.sources.teams;
  const nextExam = data.exams.find((e) => !e.past && e.date);
  const pending = data.tasks.filter((t) => t.state !== "done");
  const overdue = pending.filter((t) => t.state === "overdue").length;
  const next = pending.find((t) => t.due && t.state === "open");

  return (
    <div className="rail-row">
      <Link href="/school" className="group -m-1.5 flex gap-3 rounded-lg p-1.5 transition-colors hover:bg-fill">
        <span className="grid w-7 shrink-0 justify-center pt-0.5 text-muted" aria-hidden>
          <SchoolIcon className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          {!connected ? (
            <span className="block text-sm text-muted">Not connected yet.</span>
          ) : (
            <>
              <span className="block text-sm">
                {nextExam?.date ? (
                  <>
                    <span className="font-medium tabular-nums">{daysUntil(nextExam.date)} days</span>{" "}
                    <span className="text-muted">to {nextExam.subject} exam</span>
                  </>
                ) : (
                  <span className="text-muted">No exams coming up</span>
                )}
              </span>
              <span className="block text-xs text-muted">
                {pending.length} open
                {overdue > 0 && <span className="text-danger"> · {overdue} overdue</span>}
                {next?.due && <span> · next {relDay(next.due)}</span>}
              </span>
            </>
          )}
        </span>
      </Link>
    </div>
  );
}
