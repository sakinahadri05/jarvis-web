"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ChatPanel } from "./chat-panel";
import { WeatherWidget } from "./weather-widget";
import { SchoolWidget } from "./school-widget";
import { CalendarWidget } from "./calendar-widget";
import { BriefingWidget } from "./briefing-widget";
import { useLocation } from "./use-location";
import { ThemeToggle } from "./theme-toggle";

export function Dashboard() {
  const router = useRouter();
  const location = useLocation();
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) => setEmail(data.user?.email ?? null));
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="mx-auto flex h-dvh w-full max-w-6xl flex-col gap-4 p-3 sm:p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="logo text-xl">
            SAKI
          </span>
          <span className="hidden items-center gap-1.5 sm:flex">
            <span className="pulse-dot size-1.5 rounded-full bg-accent" />
            <span className="hud-label">Online</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3">
          <Clock />
          <ThemeToggle />
          <Link
            href="/school"
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            🎓 School
          </Link>
          <Link
            href="/memory"
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            🧠 Memory
          </Link>
          <Link
            href="/connections"
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            🔗 Connections
          </Link>
          {email && <span className="hidden text-sm text-muted md:inline">{email}</span>}
          <button
            onClick={signOut}
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            Sign out
          </button>
        </div>
      </header>

      <ChatPanel
        coords={location.coords}
        sidebarTop={
          <div className="flex flex-col gap-3">
            <BriefingWidget />
            <WeatherWidget location={location} />
            <CalendarWidget />
            <SchoolWidget />
          </div>
        }
      />
    </div>
  );
}

function formatTime() {
  return new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

function subscribeClock(onChange: () => void) {
  const id = setInterval(onChange, 15_000);
  return () => clearInterval(id);
}

function Clock() {
  // Empty on the server, current time in the browser (no hydration mismatch).
  const time = useSyncExternalStore(subscribeClock, formatTime, () => "");
  if (!time) return null;
  return <span className="font-mono text-sm tabular-nums text-muted">{time}</span>;
}
