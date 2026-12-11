"use client";

import { useSyncExternalStore } from "react";

// Read-aloud with the device's own voices (Web Speech API): free, offline-capable, works in Safari and the installed app.
// Browsers only let a page speak after the user has tapped or typed once; installSpeechUnlock() uses the
// first tap anywhere in the app for that, so the briefing can start by itself after login or navigation.

const KEY = "jarvis.voice";

export type VoiceSettings = { voiceURI: string | null; rate: number; auto: boolean };
const DEFAULTS: VoiceSettings = { voiceURI: null, rate: 1, auto: true };

export const speechSupported = () => typeof window !== "undefined" && "speechSynthesis" in window;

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
  if (!speechSupported() || unlocked) return;
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    window.speechSynthesis.speak(u);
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
      } else if (i === parts.length - 1) {
        h.onEnd?.(); // also when something else (a voice preview) cut it off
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
