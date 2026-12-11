"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ChatPanel } from "./chat-panel";
import { WeatherWidget } from "./weather-widget";
import { SchoolWidget } from "./school-widget";
import { CalendarWidget } from "./calendar-widget";
import { briefingSeenToday } from "./briefing-widget";
import { useLocation } from "./use-location";

const noSubscribe = () => () => {};

// Below the shared header (app/(app)/layout.tsx): today at a glance + chats on the left, the chat on the right.
export function Dashboard() {
  const router = useRouter();
  const location = useLocation();
  // The full-screen briefing comes first once a day (true on the server, so nothing flashes there).
  const seenBriefing = useSyncExternalStore(noSubscribe, briefingSeenToday, () => true);

  useEffect(() => {
    if (!seenBriefing) router.replace("/briefing");
  }, [seenBriefing, router]);

  if (!seenBriefing) return null;

  return (
    <div className="mx-auto flex h-[calc(100dvh-3rem-1px-var(--safe-top))] w-full max-w-6xl flex-col overflow-y-auto px-3 pt-3 pb-[max(0.75rem,var(--safe-bottom))] sm:px-5 sm:pt-4 md:overflow-visible">
      <ChatPanel
        coords={location.coords}
        sidebarTop={
          <section>
            <h2 className="rail-label hidden md:block">Today</h2>
            <div className="divide-y divide-line-soft rounded-xl border border-line bg-surface">
              <WeatherWidget location={location} />
              <CalendarWidget />
              <SchoolWidget />
            </div>
          </section>
        }
      />
    </div>
  );
}
