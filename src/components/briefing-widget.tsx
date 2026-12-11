"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Briefing } from "@/lib/jarvis/briefing";
import { Markdown } from "./markdown";

export type { Briefing };

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Opens a chat in the chat panel (see chat-panel.tsx). */
export function openConversationInChat(id: string) {
  window.dispatchEvent(new CustomEvent("jarvis:open-conversation", { detail: id }));
}

/* The full-screen briefing shows once a day (and after every login); this remembers that it was seen. */
const SEEN_KEY = "jarvis.briefingSeen";
const localDay = () => new Intl.DateTimeFormat("en-CA").format(new Date());

export function markBriefingSeen() {
  try {
    localStorage.setItem(SEEN_KEY, localDay());
  } catch {
    // Private mode: it just shows again next time.
  }
}

export function briefingSeenToday(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === localDay();
  } catch {
    return true;
  }
}

/** Today's briefing: loads the stored one, or asks the server to write it. */
export function useTodayBriefing() {
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [status, setStatus] = useState<"loading" | "writing" | "ready" | "error">("loading");

  async function create(force: boolean) {
    setStatus("writing");
    try {
      const res = await fetch("/api/briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tz: tz(), force }),
      });
      const data = await res.json();
      if (!res.ok || !data.briefing) throw new Error();
      setBriefing(data.briefing);
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  }

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/briefing?tz=${encodeURIComponent(tz())}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        if (d.briefing) {
          setBriefing(d.briefing);
          setStatus("ready");
        } else {
          create(false);
        }
      })
      .catch(() => !cancelled && setStatus("error"));
    return () => {
      cancelled = true;
    };
  }, []);

  return { briefing, status, create };
}

/** Today's morning briefing on the dashboard. Written by the morning cron, or here on first visit of the day. */
export function BriefingWidget() {
  const { briefing, status, create } = useTodayBriefing();
  const [expanded, setExpanded] = useState(false);

  const day = briefing
    ? new Date(`${briefing.day}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    : "";

  return (
    <section className="hud-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="hud-label">☀️ Briefing{day && ` · ${day}`}</h2>
        <button
          onClick={() => create(true)}
          disabled={status === "writing" || status === "loading"}
          className="text-xs text-muted transition-colors hover:text-accent disabled:opacity-40"
          title="Write a fresh briefing with the latest data"
        >
          Refresh
        </button>
      </div>

      {status === "loading" || (status === "writing" && !briefing) ? (
        <div className="mt-3 space-y-2" aria-busy="true">
          {status === "writing" && <p className="text-xs text-muted">Preparing your briefing…</p>}
          <div className="h-3 w-40 animate-pulse rounded bg-fill" />
          <div className="h-3 w-full animate-pulse rounded bg-fill" />
          <div className="h-3 w-3/4 animate-pulse rounded bg-fill" />
        </div>
      ) : status === "error" && !briefing ? (
        <p className="mt-2 text-sm text-danger">
          Could not prepare the briefing.{" "}
          <button onClick={() => create(false)} className="text-accent hover:underline">
            Try again
          </button>
        </p>
      ) : briefing ? (
        <div className={`mt-2 transition-opacity ${status === "writing" ? "opacity-40" : ""}`}>
          <div
            className={`briefing-text text-sm ${
              expanded ? "" : "max-h-40 overflow-hidden [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"
            }`}
          >
            <Markdown>{briefing.content}</Markdown>
          </div>
          <div className="mt-2 flex items-center justify-between text-xs">
            <span className="flex items-center gap-3">
              <button onClick={() => setExpanded((v) => !v)} className="text-accent hover:underline">
                {expanded ? "Show less" : "Read all"}
              </button>
              <Link href="/briefing" className="text-muted transition-colors hover:text-accent">
                Full screen
              </Link>
            </span>
            {briefing.conversationId && (
              <button
                onClick={() => openConversationInChat(briefing.conversationId!)}
                className="text-muted transition-colors hover:text-accent"
              >
                Ask about it →
              </button>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
