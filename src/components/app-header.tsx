"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { ChatIcon, ChevronIcon, LinkIcon, MemoryIcon, SchoolIcon, SunriseIcon } from "./icons";
import { ThemeToggle } from "./theme-toggle";

// One header for every page: wordmark, plain text navigation, clock, theme and account menu.

const NAV = [
  { href: "/", label: "Chat", Icon: ChatIcon },
  { href: "/briefing", label: "Briefing", Icon: SunriseIcon },
  { href: "/school", label: "School", Icon: SchoolIcon },
  { href: "/memory", label: "Memory", Icon: MemoryIcon },
  { href: "/connections", label: "Connections", Icon: LinkIcon },
];

/** "sakina.hadri2020@gmail.com" -> "Sakina" */
export function displayName(email: string | null | undefined, metaName?: unknown): string {
  if (typeof metaName === "string" && metaName.trim()) return metaName.trim().split(/\s+/)[0];
  const first = (email ?? "").split("@")[0].split(/[._\-+0-9]/).find(Boolean) ?? "";
  return first ? first[0].toUpperCase() + first.slice(1) : "You";
}

export function AppHeader() {
  const path = usePathname();
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 sm:gap-4">
      <Link href="/" className="logo mr-1 text-lg sm:mr-3">
        SAKI
      </Link>
      <nav aria-label="Main" className="flex min-w-0 items-center gap-0.5">
        {NAV.map(({ href, label, Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              title={label}
              className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
                active ? "bg-fill-strong text-foreground" : "text-muted hover:bg-fill hover:text-foreground"
              }`}
            >
              <Icon className="size-4 shrink-0" />
              <span className="hidden lg:inline">{label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="ml-auto flex items-center gap-1 sm:gap-2">
        <Clock />
        <ThemeToggle />
        <AccountMenu />
      </div>
    </header>
  );
}

function subscribeClock(onChange: () => void) {
  const id = setInterval(onChange, 15_000);
  return () => clearInterval(id);
}
const formatTime = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function Clock() {
  // Empty on the server, current time in the browser (no hydration mismatch).
  const time = useSyncExternalStore(subscribeClock, formatTime, () => "");
  if (!time) return null;
  return <span className="mr-1 hidden text-sm tabular-nums text-muted sm:inline">{time}</span>;
}

function AccountMenu() {
  const router = useRouter();
  const [user, setUser] = useState<{ email: string | null; name: string } | null>(null);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) =>
        setUser({ email: data.user?.email ?? null, name: displayName(data.user?.email, data.user?.user_metadata?.name) }),
      );
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const name = user?.name ?? "";
  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-lg py-1 pl-1 pr-2 text-sm text-muted transition-colors hover:bg-fill hover:text-foreground"
      >
        <span className="grid size-7 place-items-center rounded-full bg-accent/15 text-xs font-semibold text-accent">
          {name ? name[0] : "·"}
        </span>
        <span className="hidden sm:inline">{name}</span>
        <ChevronIcon className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          role="menu"
          className="menu-pop absolute right-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
        >
          <p className="px-2.5 pb-2 pt-1.5 text-xs text-muted">
            Signed in as <span className="text-foreground">{name}</span>
            {user?.email && <span className="mt-0.5 block truncate">{user.email}</span>}
          </p>
          <div className="my-1 h-px bg-line-soft" />
          <button
            role="menuitem"
            type="button"
            onClick={signOut}
            className="w-full rounded-lg px-2.5 py-2 text-left text-sm text-muted transition-colors hover:bg-fill hover:text-foreground"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
