"use client";

import { useEffect, useState } from "react";
import { autoSyncSchoolCalendar, syncSchoolCalendar, type SyncState } from "./school-utils";

/** Pill on the School page: exams and submissions are mirrored into the "Schule (Jarvis)" Apple calendar. */
export function SchoolCalendarSync() {
  const [state, setState] = useState<SyncState | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let cancelled = false;
    autoSyncSchoolCalendar().then((s) => {
      if (cancelled) return;
      setState(s);
      setBusy(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function syncNow() {
    setBusy(true);
    setState(await syncSchoolCalendar());
    setBusy(false);
  }

  if (state?.status === "off") return null;
  const time = state ? new Date(state.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
  const r = state?.status === "ok" ? state.result : null;
  const changes = r ? [r.created && `${r.created} new`, r.updated && `${r.updated} updated`, r.deleted && `${r.deleted} removed`].filter(Boolean).join(", ") : "";

  return (
    <div
      className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${
        state?.status === "error" ? "border-red-400/30 text-red-300" : "border-white/10 text-muted"
      }`}
      title={
        r
          ? `${r.exams} exams and ${r.submissions} submissions in "${r.calendar}"${changes ? ` (${changes})` : ""}`
          : state?.status === "error"
            ? state.error
            : undefined
      }
    >
      <span>
        📅 Apple Calendar
        {busy ? " · syncing…" : state?.status === "ok" ? ` · ${r!.exams + r!.submissions} entries · ${time}` : state?.status === "error" ? " · sync failed" : ""}
      </span>
      <button onClick={syncNow} disabled={busy} className="text-accent hover:underline disabled:opacity-40">
        Sync
      </button>
    </div>
  );
}
