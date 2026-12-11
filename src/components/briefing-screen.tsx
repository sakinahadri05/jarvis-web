"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { BriefingData } from "@/lib/jarvis/briefing";
import { createClient } from "@/lib/supabase/client";
import { displayName } from "./app-header";
import { markBriefingSeen, useTodayBriefing } from "./briefing-widget";
import { ArrowIcon, CalendarIcon, ChevronIcon, SchoolIcon } from "./icons";
import { weatherIcon } from "./weather-icons";
import { canReadAloud, saveVoiceSettings, say, useAzure, useVoices, useVoiceSettings, type AzureVoice } from "./speech";

// Full-screen briefing, like a lock screen: clock, Saki's headline, and tiles to explore the day.
// Shown after login and on the first visit of each day. Any key or a click on the background goes home.

const HOME = "/";
const ACTIVE_CHAT_KEY = "jarvis.activeConversation"; // read by chat-panel.tsx on load

type Weather = BriefingData["weather"];
type Calendar = BriefingData["calendar"];
type School = BriefingData["school"];

function subscribeTick(onChange: () => void) {
  const id = setInterval(onChange, 1000);
  return () => clearInterval(id);
}
const timeNow = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateNow = () => new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const hourNow = () => new Date().getHours();

function greeting(hour: number) {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function inDays(n: number) {
  if (n < 0) return `${-n} ${n === -1 ? "day" : "days"} overdue`;
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n} days`;
}

const plain = (s: string) => s.replace(/\*\*|__|`|^#+\s*/g, "").trim();

/** Headline + bullets from the model's text. Older, longer briefings still give a usable headline. */
function parseNote(content: string) {
  const lines = content.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bullets = lines.filter((l) => /^([-*•]|\d+\.)\s+/.test(l)).map((l) => plain(l.replace(/^([-*•]|\d+\.)\s+/, "")));
  const first = lines.find((l) => !/^([-*•]|\d+\.)\s+/.test(l)) ?? "";
  const headline = plain(first).split(/(?<=[.!?])\s+/)[0] ?? "";
  return { headline, bullets: bullets.slice(0, 3) };
}

const sentence = (s: string) => {
  const t = s.replace(/°/g, " degrees").replace(/[·•]/g, ",").trim();
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** What Saki says out loud: greeting, headline, weather, calendar, then the tips. Short on purpose. */
function buildScript(name: string, hour: number, note: ReturnType<typeof parseNote> | null, data: BriefingData | null) {
  const parts = [`${greeting(hour)}${name ? `, ${name}` : ""}.`, `It's ${dateNow()}.`];
  if (note?.headline) parts.push(sentence(note.headline));
  const w = data?.weather;
  if (w && "now" in w && w.now && w.today) {
    parts.push(
      `Right now it's ${w.now.temperature} degrees and ${w.now.condition.toLowerCase()}.`,
      `Today between ${w.today.min} and ${w.today.max} degrees, with a ${w.today.rain_chance} percent chance of rain.`,
    );
  }
  const c = data?.calendar;
  if (c && !("error" in c) && c.connected && "today" in c) {
    const today = c.today ?? [];
    if (today.length === 0) parts.push("Nothing in your calendar today.");
    else {
      parts.push(`You have ${today.length} ${today.length === 1 ? "event" : "events"} today.`);
      today.slice(0, 3).forEach((e) => parts.push(sentence(`${e.when}, ${e.title}`)));
    }
  }
  (note?.bullets ?? []).forEach((b) => parts.push(sentence(b)));
  return parts.join(" ");
}

export function BriefingScreen() {
  const router = useRouter();
  const { briefing, status, create } = useTodayBriefing();
  const rootRef = useRef<HTMLDivElement>(null);
  const leavingRef = useRef(false);
  const [name, setName] = useState("");
  const [speech, setSpeech] = useState<"idle" | "playing" | "blocked">("idle");
  const stopRef = useRef<(() => void) | null>(null);
  const autoRef = useRef(false);
  const voiceSettings = useVoiceSettings();
  const voices = useVoices();
  const azureState = useAzure();

  const time = useSyncExternalStore(subscribeTick, timeNow, () => "");
  const date = useSyncExternalStore(subscribeTick, dateNow, () => "");
  const hour = useSyncExternalStore(subscribeTick, hourNow, () => 9);

  // Next keeps a visited page alive in the background, so reset the exit animation each time it shows.
  useEffect(() => {
    leavingRef.current = false;
    rootRef.current?.classList.remove("is-leaving");
    markBriefingSeen();
    router.prefetch(HOME);
    autoRef.current = false; // read aloud again on every visit
    return () => {
      stopRef.current?.();
      stopRef.current = null;
    };
  }, [router]);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data }) => setName(displayName(data.user?.email, data.user?.user_metadata?.name)));
  }, []);

  function leave(to = HOME) {
    if (leavingRef.current) return;
    leavingRef.current = true;
    stopSpeaking();
    rootRef.current?.classList.add("is-leaving");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => router.push(to), reduced ? 0 : 300);
  }

  function ask(question: string) {
    const q = question.trim();
    if (q) leave(`${HOME}?ask=${encodeURIComponent(q)}&send=1`);
  }

  // Any key goes home, except shortcuts, typing in the ask bar and keys meant for a focused control.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (["Shift", "Control", "Alt", "Meta", "Tab", "CapsLock"].includes(e.key)) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;
      if (target?.closest("button, a, [role=slider], [role=tab]") && /^(Enter| |Arrow|Home|End)/.test(e.key)) return;
      e.preventDefault();
      leave();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function onBackgroundClick(e: React.MouseEvent) {
    const target = e.target as HTMLElement;
    if (target.closest(".tile, a, button, input, form, header")) return;
    if (window.getSelection()?.toString()) return; // selecting text is not "continue"
    leave();
  }

  function askAboutIt() {
    if (!briefing?.conversationId) return;
    localStorage.setItem(ACTIVE_CHAT_KEY, briefing.conversationId);
    leave();
  }

  const data = briefing?.data ?? null;
  const preparing = !briefing && (status === "loading" || status === "writing");
  const note = briefing ? parseNote(briefing.content) : null;
  const script = briefing ? buildScript(name, hour, note, data) : "";

  function startSpeaking() {
    stopRef.current?.();
    stopRef.current = say(script, voiceSettings, voices, {
      onStart: () => setSpeech("playing"),
      onEnd: () => setSpeech("idle"),
      onBlocked: () => setSpeech("blocked"),
    });
  }

  function stopSpeaking() {
    stopRef.current?.();
    stopRef.current = null;
  }

  // Read the briefing aloud by itself once it is there (if the browser allows it; otherwise "Tap to listen").
  const voicesReady =
    voiceSettings.engine === "azure" && azureState.status !== "off"
      ? azureState.status === "ready"
      : voices.length > 0 || !voiceSettings.voiceURI;
  useEffect(() => {
    if (!script || !name || !voiceSettings.auto || !voicesReady || autoRef.current || !canReadAloud()) return;
    const t = setTimeout(() => {
      autoRef.current = true;
      startSpeaking();
    }, 500);
    return () => clearTimeout(t);
  });

  return (
    <div ref={rootRef} onClick={onBackgroundClick} className="briefing-screen fixed inset-0 overflow-x-hidden overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 pb-20 pt-[calc(0.75rem+var(--safe-top))] sm:px-8">
        <header className="flex h-12 items-center justify-between gap-3">
          <span className="logo text-sm">SAKI</span>
          <div className="flex items-center gap-1">
            {canReadAloud() && script && (
              <SpeechControls
                playing={speech === "playing"}
                onToggle={() => (speech === "playing" ? stopSpeaking() : startSpeaking())}
              />
            )}
            <button
              type="button"
              onClick={() => create(true)}
              disabled={status === "writing" || status === "loading"}
              title="Write a fresh briefing with the latest data"
              className="rounded-lg px-3 py-1.5 text-sm text-muted transition-colors hover:bg-fill hover:text-foreground disabled:opacity-40"
            >
              {status === "writing" && briefing ? "Refreshing…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={() => leave()}
              className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-muted transition-colors hover:bg-fill hover:text-foreground"
            >
              Home <ArrowIcon className="size-3.5" />
            </button>
          </div>
        </header>

        {/* Hero */}
        <section className="rise mt-[3vh] text-center">
          <p className="text-sm text-muted">{date || " "}</p>
          <p className="mt-1 text-[clamp(4rem,12vw,7rem)] font-extralight leading-none tracking-tight tabular-nums">
            {time || " "}
          </p>
          <p className="mt-4 text-muted">
            {greeting(hour)}
            {name && `, ${name}`}.
          </p>
          <div className="mx-auto mt-2 min-h-8 max-w-2xl">
            {preparing ? (
              <p className="animate-pulse text-xl text-muted">Saki is looking at your day…</p>
            ) : note?.headline ? (
              <p className={`text-xl font-medium leading-snug sm:text-2xl ${status === "writing" ? "opacity-40" : ""}`}>
                {note.headline}
              </p>
            ) : status === "error" ? (
              <p className="text-danger">
                Could not prepare the briefing.{" "}
                <button type="button" onClick={() => create(false)} className="text-accent hover:underline">
                  Try again
                </button>
              </p>
            ) : null}
          </div>
          {speech === "blocked" && (
            <button
              type="button"
              onClick={startSpeaking}
              className="rise mt-5 inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm text-muted transition-colors hover:text-foreground active:bg-fill"
            >
              <SpeakerIcon className="size-4" /> Tap to listen
            </button>
          )}
        </section>

        {/* Tiles */}
        <section className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-3">
          <Tile className="md:col-span-2" delay={60}>
            {preparing ? <Skeleton /> : <WeatherTile w={data?.weather} />}
          </Tile>
          <Tile delay={120}>
            {preparing ? <Skeleton /> : <AgendaTile c={data?.calendar} />}
          </Tile>
          <Tile className="md:col-span-2" delay={180}>
            {preparing ? <Skeleton /> : <SchoolTile s={data?.school} onAsk={ask} />}
          </Tile>
          <Tile delay={240}>
            <TipsTile
              bullets={note?.bullets ?? []}
              preparing={preparing}
              day={briefing?.day ?? ""}
              onAskAboutIt={briefing?.conversationId ? askAboutIt : undefined}
            />
          </Tile>
        </section>

        <AskBar onAsk={ask} />
      </div>

      <div className="pointer-events-none fixed inset-x-0 bottom-0 bg-gradient-to-t from-background via-background/90 to-transparent pb-[max(1rem,var(--safe-bottom))] pt-10">
        <p className="briefing-hint text-center text-xs text-muted">Press any key or click outside the cards to continue</p>
      </div>
    </div>
  );
}

/* ---------- read aloud ---------- */

function SpeakerIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" />
    </svg>
  );
}

const DEVICE = "device";
const SAMPLE = "Hi, I'm Saki. This is how your briefing will sound.";

/** Azure locales for the language picker: English first, then alphabetical. */
function languagesOf(voices: AzureVoice[]) {
  const seen = new Map<string, string>();
  voices.forEach((v) => seen.set(v.locale, v.localeName));
  return [...seen.entries()].sort(
    ([a, an], [b, bn]) => Number(b.startsWith("en")) - Number(a.startsWith("en")) || an.localeCompare(bn),
  );
}

function SpeechControls({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  const settings = useVoiceSettings();
  const deviceVoices = useVoices();
  const az = useAzure();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const azureOn = az.status === "ready" && az.voices.length > 0;
  const usingAzure = azureOn && settings.engine === "azure";
  const azureVoiceId = settings.azureVoice ?? az.defaultVoice;
  const azureVoice = az.voices.find((v) => v.id === azureVoiceId);
  const [langPick, setLangPick] = useState<string | null>(null);
  const language = langPick ?? (usingAzure ? (azureVoice?.locale ?? "en-US") : DEVICE);
  const languages = azureOn ? languagesOf(az.voices) : [];
  const currentDevice = deviceVoices.find((v) => v.voiceURI === settings.voiceURI) ?? deviceVoices[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !boxRef.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function choose(patch: Parameters<typeof saveVoiceSettings>[0]) {
    saveVoiceSettings(patch);
    say(SAMPLE, { ...settings, ...patch }, deviceVoices);
  }

  const voiceOptions =
    language === DEVICE
      ? deviceVoices.map((v) => ({ id: v.voiceURI, label: `${v.name} (${v.lang})` }))
      : az.voices
          .filter((v) => v.locale === language)
          .map((v) => ({ id: v.id, label: `${v.name} · ${v.gender}${v.multilingual ? " · multilingual" : ""}` }));
  const selectedVoice = language === DEVICE ? (currentDevice?.voiceURI ?? "") : usingAzure && azureVoice?.locale === language ? azureVoiceId : "";

  const field = "mt-1 w-full rounded-lg border border-line bg-inset px-2 py-2 text-base outline-none focus:border-accent/50";

  return (
    <div ref={boxRef} className="relative flex items-center">
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? "Stop reading" : "Read the briefing aloud"}
        title={playing ? "Stop" : "Listen"}
        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors hover:bg-fill ${
          playing ? "text-accent" : "text-muted hover:text-foreground"
        }`}
      >
        {playing ? (
          <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden>
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
        ) : (
          <SpeakerIcon className="size-4" />
        )}
        <span className="hidden sm:inline">{playing ? "Stop" : "Listen"}</span>
      </button>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Voice settings"
        aria-expanded={open}
        className="grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-fill hover:text-foreground"
      >
        <ChevronIcon className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="menu-pop absolute right-0 top-full z-40 mt-1.5 w-[min(20rem,calc(100vw-2rem))] space-y-4 rounded-xl border border-line bg-surface p-4 text-sm shadow-lg">
          {azureOn && (
            <label className="block">
              <span className="text-xs text-muted">Language</span>
              <select value={language} onChange={(e) => setLangPick(e.target.value)} className={field}>
                {languages.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
                <option value={DEVICE}>Voices on this device</option>
              </select>
            </label>
          )}
          <label className="block">
            <span className="text-xs text-muted">Voice{azureOn && language !== DEVICE ? " · Microsoft" : ""}</span>
            <select
              value={selectedVoice}
              onChange={(e) =>
                language === DEVICE
                  ? choose({ engine: "device", voiceURI: e.target.value })
                  : choose({ engine: "azure", azureVoice: e.target.value })
              }
              className={field}
            >
              {!selectedVoice && <option value="">Choose a voice…</option>}
              {voiceOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="flex justify-between text-xs text-muted">
              Speed <span className="tabular-nums">{settings.rate.toFixed(1)}×</span>
            </span>
            <input
              type="range"
              min={0.7}
              max={1.5}
              step={0.1}
              value={settings.rate}
              onChange={(e) => saveVoiceSettings({ rate: Number(e.target.value) })}
              onPointerUp={(e) => say(SAMPLE, { ...settings, rate: Number(e.currentTarget.value) }, deviceVoices)}
              className="mt-2 w-full accent-[var(--accent)]"
            />
          </label>
          <label className="flex items-center justify-between gap-3">
            <span>Read aloud automatically</span>
            <input
              type="checkbox"
              checked={settings.auto}
              onChange={(e) => saveVoiceSettings({ auto: e.target.checked })}
              className="size-4 accent-[var(--accent)]"
            />
          </label>
          <p className="text-xs leading-relaxed text-muted">
            {az.status === "off"
              ? "Natural Microsoft voices are not set up yet (AZURE_SPEECH_KEY and AZURE_SPEECH_REGION in Vercel)."
              : azureOn
                ? "The briefing is in English: English or “multilingual” voices sound best."
                : "Loading voices…"}
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------- layout pieces ---------- */

function Tile({ className = "", delay, children }: { className?: string; delay: number; children: ReactNode }) {
  return (
    <section className={`tile rise hud-panel min-w-0 p-5 ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </section>
  );
}

function TileTitle({ icon, children, right }: { icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        {icon && <span className="text-muted">{icon}</span>}
        {children}
      </h2>
      {right}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2" aria-busy="true">
      <div className="h-4 w-24 animate-pulse rounded bg-fill" />
      <div className="h-16 w-full animate-pulse rounded bg-fill" />
      <div className="h-3 w-2/3 animate-pulse rounded bg-fill" />
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}

/* ---------- weather (data may come from older briefings, so every field is checked) ---------- */

/** Briefings written before weather codes were stored only have the condition text. */
function iconFromText(condition: string) {
  const c = condition.toLowerCase();
  if (c.includes("thunder")) return "⛈️";
  if (c.includes("snow")) return "❄️";
  if (c.includes("drizzle")) return "🌦️";
  if (c.includes("rain") || c.includes("shower")) return "🌧️";
  if (c.includes("fog")) return "🌁";
  if (c.includes("overcast")) return "☁️";
  if (c.includes("partly") || c.includes("cloud")) return "⛅";
  if (c.includes("clear") || c.includes("sun")) return "☀️";
  return "🌡️";
}
const iconOf = (code: unknown, condition: string, day = true) =>
  typeof code === "number" ? weatherIcon(code, day) : iconFromText(condition);

type Hour = { time: string; temperature: number; code: number; is_day: boolean; rain_chance: number };

function WeatherTile({ w }: { w: Weather | undefined }) {
  if (!w || !("now" in w) || !w.now || !w.today) return <Note>{w && "error" in w ? w.error : "No weather data."}</Note>;
  const hourly = ("hourly" in w && Array.isArray(w.hourly) ? w.hourly : []) as Hour[];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-3">
          <span className="text-4xl" aria-hidden>
            {iconOf(w.now.code, w.now.condition, w.now.is_day !== false)}
          </span>
          <div>
            <p className="text-3xl font-light tabular-nums">{w.now.temperature}°</p>
            <p className="text-xs text-muted">{w.now.condition}</p>
          </div>
        </div>
        <div className="text-sm text-muted">
          <p className="tabular-nums">
            <span className="text-foreground">
              {w.today.min}° – {w.today.max}°
            </span>{" "}
            · rain {w.today.rain_chance}%
          </p>
          <p className="text-xs">{w.place}</p>
        </div>
      </div>
      {hourly.length > 2 ? (
        <HourlyChart hours={hourly} />
      ) : w.dayparts.length > 0 ? (
        <ul className="mt-4 grid grid-cols-3 gap-2 text-center">
          {w.dayparts.map((d) => (
            <li key={d.part} className="rounded-lg bg-fill px-1 py-2">
              <p className="text-[11px] capitalize text-muted">{d.part}</p>
              <p className="text-lg" aria-hidden>
                {iconOf("code" in d ? d.code : undefined, d.condition)}
              </p>
              <p className="text-sm tabular-nums">{d.temperature}°</p>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Temperature line with rain bars. Drag, hover or use the arrow keys to look at any hour. */
function HourlyChart({ hours }: { hours: Hour[] }) {
  const [sel, setSel] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const n = hours.length;
  const temps = hours.map((h) => h.temperature);
  const hi = Math.max(...temps);
  const lo = Math.min(...temps);
  const span = Math.max(4, hi - lo);
  const mid = (hi + lo) / 2;
  const W = 100;
  const H = 100;
  const x = (i: number) => (i / (n - 1)) * W;
  const y = (t: number) => 12 + ((mid + span / 2 - t) / span) * 50; // line lives in the top ~60%
  const line = hours.map((h, i) => `${i ? "L" : "M"}${x(i).toFixed(2)},${y(h.temperature).toFixed(2)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const cur = hours[sel];

  function pick(clientX: number) {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const ratio = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    setSel(Math.round(ratio * (n - 1)));
  }

  return (
    <div className="mt-4">
      <p className="flex items-center gap-2 text-sm" aria-live="polite">
        <span className="w-12 tabular-nums text-muted">{sel === 0 ? "Now" : cur.time}</span>
        <span aria-hidden>{weatherIcon(cur.code, cur.is_day)}</span>
        <span className="font-medium tabular-nums">{cur.temperature}°</span>
        <span className="text-muted">· rain {cur.rain_chance}%</span>
      </p>
      <div
        ref={boxRef}
        role="slider"
        tabIndex={0}
        aria-label="Hourly forecast"
        aria-valuemin={0}
        aria-valuemax={n - 1}
        aria-valuenow={sel}
        aria-valuetext={`${cur.time}: ${cur.temperature} degrees, rain ${cur.rain_chance} percent`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e.clientX);
        }}
        onPointerMove={(e) => (e.buttons || e.pointerType === "mouse") && pick(e.clientX)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setSel((s) => Math.min(n - 1, s + 1));
          else if (e.key === "ArrowLeft") setSel((s) => Math.max(0, s - 1));
          else if (e.key === "Home") setSel(0);
          else if (e.key === "End") setSel(n - 1);
          else return;
          e.preventDefault();
        }}
        className="relative mt-2 h-28 cursor-ew-resize touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="temp-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill="url(#temp-fill)" />
          {hours.map((h, i) => {
            const bh = (h.rain_chance / 100) * 22;
            return (
              <rect
                key={i}
                x={x(i) - 0.7}
                y={H - bh}
                width={1.4}
                height={bh}
                rx={0.6}
                fill="var(--accent)"
                opacity={i === sel ? 0.7 : 0.28}
              />
            );
          })}
          <path d={line} fill="none" stroke="var(--accent)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
          <line x1={x(sel)} x2={x(sel)} y1={0} y2={H} stroke="var(--line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <span
          className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-accent transition-[left,top] duration-75"
          style={{ left: `${x(sel)}%`, top: `${y(cur.temperature)}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[11px] tabular-nums text-muted">
        {hours.map((h, i) => (i % 3 === 0 ? <span key={i}>{i === 0 ? "Now" : h.time.slice(0, 2)}</span> : null))}
      </div>
    </div>
  );
}

/* ---------- agenda ---------- */

function AgendaTile({ c }: { c: Calendar | undefined }) {
  const title = <TileTitle icon={<CalendarIcon className="size-4" />}>Today</TileTitle>;
  if (!c) return <>{title}<Note>No calendar data.</Note></>;
  if ("error" in c) return <>{title}<Note>{c.error}</Note></>;
  if (!c.connected || !("today" in c)) return <>{title}<Note>Apple Calendar is not connected.</Note></>;
  const today = c.today ?? [];
  const tomorrow = c.tomorrow ?? [];
  return (
    <div>
      {title}
      {today.length === 0 ? (
        <div className="rounded-lg bg-fill px-3 py-4 text-center">
          <p className="text-sm font-medium">Free day</p>
          <p className="text-xs text-muted">Nothing in your calendar.</p>
        </div>
      ) : (
        <ol className="relative space-y-3 border-l border-line pl-4">
          {today.map((e, i) => (
            <li key={i} className="relative">
              <span className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-accent" />
              <p className="text-xs tabular-nums text-muted">{e.when}</p>
              <p className="text-sm">{e.title}</p>
              {e.location && <p className="truncate text-xs text-muted">{e.location}</p>}
            </li>
          ))}
        </ol>
      )}
      {tomorrow.length > 0 && (
        <div className="mt-4">
          <p className="text-xs text-muted">Tomorrow</p>
          <ul className="mt-1 space-y-1">
            {tomorrow.slice(0, 3).map((e, i) => (
              <li key={i} className="flex gap-2 text-xs">
                <span className="shrink-0 tabular-nums text-muted">{e.when}</span>
                <span className="truncate">{e.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------- school ---------- */

type Task = { subject: string; title: string; due: string; in_days: number; kind?: string; where_to_submit?: string };
type Exam = { subject: string; title: string; date: string; in_days: number; topics?: string; goals?: string };

function SchoolTile({ s, onAsk }: { s: School | undefined; onAsk: (q: string) => void }) {
  const [tab, setTab] = useState<"due" | "exams">("due");
  const [open, setOpen] = useState<string | null>(null);
  const title = (right?: ReactNode) => (
    <TileTitle icon={<SchoolIcon className="size-4" />} right={right}>
      School
    </TileTitle>
  );
  if (!s) return <>{title()}<Note>No school data.</Note></>;
  if ("error" in s) return <>{title()}<Note>{s.error}</Note></>;
  if (!s.connected || !("overdue" in s)) return <>{title()}<Note>Moodle and Teams are not connected.</Note></>;

  const due: Task[] = [...(s.overdue ?? []), ...(s.due_next_3_days ?? [])];
  const exams: Exam[] = [...(s.exams_next_14_days ?? [])].sort((a, b) => a.in_days - b.in_days);
  const tabs = (
    <div role="tablist" className="flex rounded-lg bg-fill p-0.5 text-xs">
      {(
        [
          ["due", `Due · ${due.length}`],
          ["exams", `Exams · ${exams.length}`],
        ] as const
      ).map(([id, label]) => (
        <button
          key={id}
          role="tab"
          type="button"
          aria-selected={tab === id}
          onClick={() => {
            setTab(id);
            setOpen(null);
          }}
          className={`rounded-md px-2.5 py-1 transition-colors ${
            tab === id ? "bg-surface text-foreground shadow-sm" : "text-muted hover:text-foreground"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <div>
      {title(tabs)}
      {tab === "due" ? (
        due.length === 0 ? (
          <Note>Nothing overdue or due in the next 3 days.</Note>
        ) : (
          <ul className="divide-y divide-line-soft">
            {due.map((t, i) => {
              const key = `t${i}`;
              const isOpen = open === key;
              return (
                <li key={key}>
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : key)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center gap-3 py-2.5 text-left"
                  >
                    <span
                      className={`w-24 shrink-0 text-xs ${t.in_days < 0 ? "text-danger" : t.in_days <= 1 ? "text-warn" : "text-muted"}`}
                    >
                      {inDays(t.in_days)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{t.title}</span>
                      <span className="block text-xs text-muted">{t.subject}</span>
                    </span>
                    <ChevronIcon className={`size-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                  {isOpen && (
                    <div className="expand mb-3 ml-0 rounded-lg bg-fill p-3 text-sm sm:ml-27">
                      <p className="text-muted">
                        Due <span className="text-foreground">{t.due}</span>
                        {t.where_to_submit && (
                          <>
                            {" "}
                            · submit in <span className="text-foreground">{t.where_to_submit}</span>
                          </>
                        )}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onAsk(
                            `Help me with my ${t.subject} task "${t.title}" (due ${t.due}${t.where_to_submit ? `, submit in ${t.where_to_submit}` : ""}). What exactly do I have to do and how do I start?`,
                          )
                        }
                        className="mt-2 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-on-accent transition-opacity hover:opacity-90"
                      >
                        Help me with this
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )
      ) : exams.length === 0 ? (
        <Note>No exams in the next 2 weeks.</Note>
      ) : (
        <ul className="divide-y divide-line-soft">
          {exams.map((e, i) => {
            const key = `e${i}`;
            const isOpen = open === key;
            return (
              <li key={key}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : key)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-3 py-2.5 text-left"
                >
                  <Countdown days={e.in_days} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{e.title}</span>
                    <span className="block text-xs text-muted">
                      {e.subject} · {e.date}
                    </span>
                  </span>
                  <ChevronIcon className={`size-4 shrink-0 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                {isOpen && (
                  <div className="expand mb-3 rounded-lg bg-fill p-3 text-sm">
                    {e.topics && <p className="line-clamp-3 text-muted">{e.topics}</p>}
                    <button
                      type="button"
                      onClick={() =>
                        onAsk(
                          `Make me a short study plan for my ${e.subject} exam "${e.title}" on ${e.date} (in ${e.in_days} days).${e.topics ? ` Topics: ${e.topics}` : ""}`,
                        )
                      }
                      className="mt-2 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-on-accent transition-opacity hover:opacity-90"
                    >
                      Make a study plan
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Ring that fills up as the exam comes closer (full = today, empty = 14+ days). */
function Countdown({ days }: { days: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const filled = Math.min(1, Math.max(0.06, 1 - days / 14));
  return (
    <span className="relative grid size-10 shrink-0 place-items-center">
      <svg viewBox="0 0 40 40" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="20" cy="20" r={r} fill="none" stroke="var(--line)" strokeWidth="3" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${filled * c} ${c}`}
        />
      </svg>
      <span className="text-xs font-medium tabular-nums">{days}d</span>
    </span>
  );
}

/* ---------- Saki's tips ---------- */

function TipsTile({
  bullets,
  preparing,
  day,
  onAskAboutIt,
}: {
  bullets: string[];
  preparing: boolean;
  day: string;
  onAskAboutIt?: () => void;
}) {
  // Ticking a tip off is just for you; it is remembered for the day on this device.
  const storeKey = `jarvis.briefingDone.${day}`;
  const [done, setDone] = useState<Set<number>>(() => new Set());
  const [loadedFor, setLoadedFor] = useState("");
  if (day && loadedFor !== day && typeof window !== "undefined") {
    setLoadedFor(day);
    try {
      setDone(new Set(JSON.parse(localStorage.getItem(storeKey) ?? "[]") as number[]));
    } catch {
      setDone(new Set());
    }
  }

  function toggle(i: number) {
    const next = new Set(done);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    setDone(next);
    try {
      localStorage.setItem(storeKey, JSON.stringify([...next]));
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex h-full flex-col">
      <TileTitle
        right={
          onAskAboutIt && (
            <button type="button" onClick={onAskAboutIt} className="text-xs text-muted transition-colors hover:text-accent">
              Ask about it
            </button>
          )
        }
      >
        Saki&apos;s take
      </TileTitle>
      {preparing ? (
        <Skeleton />
      ) : bullets.length === 0 ? (
        <Note>Nothing else to add today.</Note>
      ) : (
        <ul className="space-y-1">
          {bullets.map((b, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => toggle(i)}
                aria-pressed={done.has(i)}
                className="group flex w-full items-start gap-3 rounded-lg p-1.5 text-left text-sm transition-colors hover:bg-fill"
              >
                <span
                  className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors ${
                    done.has(i) ? "border-accent bg-accent text-on-accent" : "border-line group-hover:border-accent/60"
                  }`}
                >
                  {done.has(i) && (
                    <svg viewBox="0 0 12 12" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path d="m2.5 6.2 2.2 2.2 4.8-4.8" />
                    </svg>
                  )}
                </span>
                <span className={done.has(i) ? "text-muted line-through" : ""}>{b}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------- ask bar ---------- */

const QUICK = ["Plan my day", "What should I study today?", "What should I wear?"];

function AskBar({ onAsk }: { onAsk: (q: string) => void }) {
  const [text, setText] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    onAsk(text);
  }
  return (
    <form onSubmit={submit} className="rise mx-auto mt-6 w-full max-w-2xl" style={{ animationDelay: "300ms" }}>
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface p-1.5 pl-4 focus-within:border-accent/50">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ask Saki about your day…"
          className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-muted/70"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-on-accent transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          Ask
        </button>
      </div>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {QUICK.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onAsk(q)}
            className="rounded-full border border-line px-3 py-1 text-xs text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            {q}
          </button>
        ))}
      </div>
    </form>
  );
}
