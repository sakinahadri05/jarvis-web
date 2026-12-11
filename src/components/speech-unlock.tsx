"use client";

import { useEffect } from "react";
import { installSpeechUnlock } from "./speech";

/** Lets the first tap anywhere unlock read-aloud, so the briefing can speak on its own afterwards. */
export function SpeechUnlock() {
  useEffect(() => installSpeechUnlock(), []);
  return null;
}
