"use client";

import { useSyncExternalStore } from "react";

// Read-aloud. Preferred: Microsoft Azure neural voices through /api/tts (natural, Siri-like).
// Fallback: the device's own voices (Web Speech API) when Azure is not set up or fails.
// Browsers only let a page make sound after the user has tapped or typed once; installSpeechUnlock() uses the
// first tap anywhere in the app for that, so the briefing can start by itself after login or navigation.

const KEY = "jarvis.voice";

export type VoiceSettings = {
  engine: "azure" | "device";
  azureVoice: string | null; // Azure ShortName, e.g. en-US-AvaMultilingualNeural
  voiceURI: string | null; // device voice
  rate: number;
  auto: boolean;
};
const DEFAULTS: VoiceSettings = { engine: "azure", azureVoice: null, voiceURI: null, rate: 1, auto: true };

export const speechSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;
export const canReadAloud = () => typeof window !== "undefined" && ("speechSynthesis" in window || "Audio" in window);

/* ---------- settings ---------- */

const listeners = new Set<() => void>();
let cached: VoiceSettings | null = null;

function readSettings(): VoiceSettings {
  if (cached) return cached;
  try {
    cached = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    cached = DEFAULTS;
  }
  return cached!;
}

export function saveVoiceSettings(patch: Partial<VoiceSettings>) {
  cached = { ...readSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cached));
  } catch {
    // Private mode: not remembered.
  }
  listeners.forEach((l) => l());
}

export function useVoiceSettings(): VoiceSettings {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    readSettings,
    () => DEFAULTS,
  );
}

/* ---------- voices ---------- */

// Apple's joke voices (bells, whisper, ...) are not useful for a briefing.
const NOVELTY = new Set(
  "Albert,Bad News,Bahh,Bells,Boing,Bubbles,Cellos,Good News,Jester,Organ,Superstar,Trinoids,Whisper,Wobble,Zarvox,Junior,Ralph,Kathy,Fred,Grandma,Grandpa,Rocko,Shelley,Eddy,Flo,Reed,Sandy"
    .split(",")
    .map((n) => n.toLowerCase()),
);
const baseName = (v: SpeechSynthesisVoice) => v.name.replace(/\s*\(.*\)$/, "").trim().toLowerCase();

let voiceCache: SpeechSynthesisVoice[] = [];
const NO_VOICES: SpeechSynthesisVoice[] = [];

function readVoices() {
  const all = window.speechSynthesis.getVoices();
  const english = all
    .filter((v) => v.lang.toLowerCase().startsWith("en") && !NOVELTY.has(baseName(v)))
    .sort((a, b) => quality(b) - quality(a) || a.name.localeCompare(b.name));
  // Same list as before -> same array, so React does not re-render for nothing.
  if (english.length !== voiceCache.length || english.some((v, i) => v.voiceURI !== voiceCache[i]?.voiceURI)) {
    voiceCache = english;
  }
  return voiceCache;
}

/** Higher is better: downloaded "Premium"/"Enhanced" voices and Siri-like ones sound far more natural. */
function quality(v: SpeechSynthesisVoice) {
  let q = 0;
  if (/premium/i.test(v.name)) q += 4;
  if (/enhanced|natural|neural/i.test(v.name)) q += 3;
  if (/^en-(GB|US)/i.test(v.lang)) q += 1;
  if (v.localService) q += 0.5;
  return q;
}

export function useVoices(): SpeechSynthesisVoice[] {
  return useSyncExternalStore(
    (onChange) => {
      if (!speechSupported()) return () => {};
      window.speechSynthesis.addEventListener("voiceschanged", onChange);
      return () => window.speechSynthesis.removeEventListener("voiceschanged", onChange);
    },
    () => (speechSupported() ? readVoices() : NO_VOICES),
    () => NO_VOICES,
  );
}

export function pickVoice(voices: SpeechSynthesisVoice[], uri: string | null) {
  return voices.find((v) => v.voiceURI === uri) ?? voices[0] ?? null;
}

/* ---------- unlocking ---------- */

let unlocked = false;

/** Call once on the client: the first tap or key press anywhere lets later speech start without a tap. */
export function installSpeechUnlock() {
  if (typeof window === "undefined" || unlocked) return;
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    primeAudio();
    if (speechSupported()) {
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
    window.removeEventListener("pointerdown", unlock, true);
    window.removeEventListener("keydown", unlock, true);
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
}

/* ---------- speaking ---------- */

type Handlers = { onStart?: () => void; onEnd?: () => void; onBlocked?: () => void };

/**
 * Speaks `text` sentence by sentence (long single utterances get cut off in some browsers).
 * Calls onBlocked if the browser refuses to start because nobody has tapped yet.
 */
export function speak(text: string, settings: VoiceSettings, voice: SpeechSynthesisVoice | null, h: Handlers = {}) {
  if (!speechSupported()) return () => {};
  const synth = window.speechSynthesis;
  synth.cancel();
  const parts = text.match(/[^.!?]+[.!?]*/g)?.map((p) => p.trim()).filter(Boolean) ?? [];
  if (parts.length === 0) return () => {};

  let started = false;
  let stopped = false;
  const blockedTimer = setTimeout(() => {
    if (!started && !stopped) {
      stopped = true;
      synth.cancel();
      h.onBlocked?.();
    }
  }, 1500);

  parts.forEach((part, i) => {
    const u = new SpeechSynthesisUtterance(part);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = "en-GB";
    }
    u.rate = settings.rate;
    if (i === 0) {
      u.onstart = () => {
        started = true;
        clearTimeout(blockedTimer);
        h.onStart?.();
      };
    }
    u.onerror = (e) => {
      if (stopped) return;
      if (e.error === "not-allowed") {
        stopped = true;
        clearTimeout(blockedTimer);
        synth.cancel();
        h.onBlocked?.();
      } else {
        // Cut off by something else (a voice preview) or failed: the queue is gone, so we are done.
        stopped = true;
        clearTimeout(blockedTimer);
        h.onEnd?.();
      }
    };
    if (i === parts.length - 1) {
      u.onend = () => {
        if (!stopped) h.onEnd?.();
      };
    }
    synth.speak(u);
  });

  return () => {
    stopped = true;
    clearTimeout(blockedTimer);
    synth.cancel();
    h.onEnd?.();
  };
}

/* ---------- Azure neural voices ---------- */

export type AzureVoice = { id: string; name: string; locale: string; localeName: string; gender: string; multilingual: boolean };
type AzureState = { status: "unknown" | "loading" | "ready" | "off"; voices: AzureVoice[]; defaultVoice: string };

let azure: AzureState = { status: "unknown", voices: [], defaultVoice: "en-US-AvaMultilingualNeural" };
const azureListeners = new Set<() => void>();
const setAzure = (next: Partial<AzureState>) => {
  azure = { ...azure, ...next };
  azureListeners.forEach((l) => l());
};

function loadAzure() {
  if (azure.status !== "unknown") return;
  setAzure({ status: "loading" });
  fetch("/api/tts/voices")
    .then((r) => r.json())
    .then((d: { configured?: boolean; voices?: AzureVoice[]; defaultVoice?: string }) =>
      setAzure(
        d.configured && d.voices?.length
          ? { status: "ready", voices: d.voices, defaultVoice: d.defaultVoice ?? azure.defaultVoice }
          : { status: d.configured ? "ready" : "off" },
      ),
    )
    .catch(() => setAzure({ status: "unknown" }));
}

const SERVER_AZURE: AzureState = { status: "unknown", voices: [], defaultVoice: "en-US-AvaMultilingualNeural" };

/** Azure availability and its full voice list (loaded once per page). */
export function useAzure(): AzureState {
  return useSyncExternalStore(
    (l) => {
      azureListeners.add(l);
      loadAzure();
      return () => azureListeners.delete(l);
    },
    () => azure,
    () => SERVER_AZURE,
  );
}

let audioEl: HTMLAudioElement | null = null;
const audio = () => (audioEl ??= new Audio());

let silentUrl: string | null = null;
/** A tiny silent WAV, played inside a tap so later audio may start on its own (iOS). */
function silence() {
  if (silentUrl) return silentUrl;
  const samples = 800;
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const str = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 16000, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, samples * 2, true);
  silentUrl = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  return silentUrl;
}

/** Call inside a tap/click handler: unlocks the shared audio element for later playback. */
export function primeAudio() {
  if (typeof window === "undefined") return;
  const a = audio();
  if (!a.paused) return;
  a.src = silence();
  a.play().catch(() => {});
}

const clips = new Map<string, string>(); // text|voice|rate -> object URL
async function fetchClip(text: string, voice: string, rate: number) {
  const key = `${voice}|${rate}|${text}`;
  const hit = clips.get(key);
  if (hit) return hit;
  const res = await fetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice, rate }),
  });
  if (res.status === 501) {
    setAzure({ status: "off" });
    throw new Error("off");
  }
  if (!res.ok) throw new Error(`tts ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  clips.set(key, url);
  if (clips.size > 12) {
    const [oldKey, oldUrl] = clips.entries().next().value!;
    URL.revokeObjectURL(oldUrl);
    clips.delete(oldKey);
  }
  return url;
}

function speakAzure(text: string, settings: VoiceSettings, fallback: () => () => void, h: Handlers) {
  const a = audio();
  let stopped = false;
  let fallbackStop: (() => void) | null = null;
  window.speechSynthesis?.cancel();
  a.pause();
  primeAudio(); // keeps the tap's permission if this was started by one
  fetchClip(text, settings.azureVoice ?? azure.defaultVoice, settings.rate)
    .then((url) => {
      if (stopped) return;
      a.onended = () => !stopped && h.onEnd?.();
      a.src = url;
      return a.play().then(
        () => !stopped && h.onStart?.(),
        (err: unknown) => {
          if (stopped) return;
          if (err instanceof DOMException && err.name === "NotAllowedError") h.onBlocked?.();
          else fallbackStop = fallback();
        },
      );
    })
    .catch(() => {
      if (!stopped) fallbackStop = fallback();
    });
  return () => {
    stopped = true;
    a.pause();
    fallbackStop?.();
    h.onEnd?.();
  };
}

/**
 * Reads `text` aloud with the chosen engine; falls back to the device voice when Azure is off or fails.
 * Returns a stop function.
 */
export function say(text: string, settings: VoiceSettings, deviceVoices: SpeechSynthesisVoice[], h: Handlers = {}) {
  const device = () => speak(text, settings, pickVoice(deviceVoices, settings.voiceURI), h);
  if (settings.engine === "azure" && azure.status !== "off") return speakAzure(text, settings, device, h);
  audioEl?.pause();
  return device();
}
