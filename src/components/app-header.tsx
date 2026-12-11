"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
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

const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path.startsWith(href));

/** Signed-in user's email and first name, loaded once in the browser. */
function useUser() {
  const [user, setUser] = useState<{ email: string | null; name: string } | null>(null);
  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) =>
        setUser({ email: data.user?.email ?? null, name: displayName(data.user?.email, data.user?.user_metadata?.name) }),
      );
  }, []);
  return user;
}

/** Closes a popover on a pointer press outside `ref` or on Escape. */
function useDismiss(open: boolean, close: () => void, ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, ref]);
}

function useSignOut() {
  const router = useRouter();
  return async () => {
    await createClient().auth.signOut();
    router.replace("/login");
    router.refresh();
  };
}

export function AppHeader() {
  const path = usePathname();
  const current = NAV.find((n) => isActive(n.href, path));
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 sm:gap-4">
      <Link href="/" className="logo mr-1 text-lg sm:mr-3">
        SAKI
      </Link>
      {/* Phone: the page name, everything else lives in the menu. */}
      <span className="truncate text-sm text-muted md:hidden">{current?.label}</span>
      <nav aria-label="Main" className="hidden min-w-0 items-center gap-0.5 md:flex">
        {NAV.map(({ href, label, Icon }) => {
          const active = isActive(href, path);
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
      <div className="ml-auto hidden items-center gap-2 md:flex">
        <Clock />
        <ThemeToggle />
        <AccountMenu />
      </div>
      <MobileMenu path={path} />
    </header>
  );
}

function MobileMenu({ path }: { path: string }) {
  const user = useUser();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, boxRef);

  return (
    <div ref={boxRef} className="ml-auto md:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        aria-controls="mobile-menu"
        className="grid size-10 place-items-center rounded-lg text-foreground transition-colors active:bg-fill"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
      </button>
      {open && (
        <div
          id="mobile-menu"
          className="menu-pop absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-3rem-var(--safe-top))] overflow-y-auto border-b border-line bg-background px-3 pb-[max(0.75rem,var(--safe-bottom))] pt-2 shadow-lg"
        >
          <nav aria-label="Main" className="flex flex-col">
            {NAV.map(({ href, label, Icon }) => {
              const active = isActive(href, path);
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={close}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 rounded-lg px-3 py-3 text-base transition-colors ${
                    active ? "bg-fill-strong text-foreground" : "text-muted active:bg-fill"
                  }`}
                >
                  <Icon className="size-5 shrink-0" />
                  {label}
                </Link>
              );
            })}
          </nav>
          <div className="my-2 h-px bg-line-soft" />
          <div className="flex items-center justify-between px-3 py-1.5 text-sm text-muted">
            <span>Theme</span>
            <ThemeToggle />
          </div>
          <div className="my-2 h-px bg-line-soft" />
          <div className="flex items-center gap-3 px-3 py-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent/15 text-sm font-semibold text-accent">
              {user?.name ? user.name[0] : "·"}
            </span>
            <div className="min-w-0 flex-1 text-sm">
              <p className="text-foreground">{user?.name ?? ""}</p>
              {user?.email && <p className="truncate text-xs text-muted">{user.email}</p>}
            </div>
            <button
              type="button"
              onClick={signOut}
              className="rounded-lg px-3 py-2 text-sm text-muted transition-colors active:bg-fill"
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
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
  const user = useUser();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, boxRef);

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
