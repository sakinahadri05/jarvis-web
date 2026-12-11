// Microsoft Azure AI Speech (neural text-to-speech), server only.
// Needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION (e.g. "switzerlandnorth"). The free tier (F0) is plenty for daily briefings.

export const DEFAULT_AZURE_VOICE = "en-US-AvaMultilingualNeural";
export const MAX_TTS_CHARS = 3000;

export type AzureVoice = { id: string; name: string; locale: string; localeName: string; gender: string; multilingual: boolean };

function config() {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  return key && region ? { key, region } : null;
}

export const azureConfigured = () => config() !== null;

const escapeXml = (s: string) =>
  s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

/** MP3 audio of `text` spoken by `voice` (a ShortName like en-US-AvaMultilingualNeural). rate 1 = normal. */
export async function synthesize(text: string, voice: string, rate: number): Promise<ArrayBuffer> {
  const cfg = config();
  if (!cfg) throw new Error("Azure Speech is not configured");
  const lang = /^[a-z]{2,3}-[A-Z]{2}/.exec(voice)?.[0] ?? "en-US";
  const pct = Math.round((Math.min(2, Math.max(0.5, rate)) - 1) * 100);
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}">` +
    `<voice name="${escapeXml(voice)}"><prosody rate="${pct >= 0 ? "+" : ""}${pct}%">${escapeXml(text)}</prosody></voice></speak>`;
  const res = await fetch(`https://${cfg.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": cfg.key,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "saki-assistant",
    },
    body: ssml,
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Azure TTS ${res.status}`);
  return res.arrayBuffer();
}

let voiceCache: { at: number; voices: AzureVoice[] } | null = null;

/** Every US English neural voice Azure offers in this region (cached for a day). */
export async function listVoices(): Promise<AzureVoice[]> {
  const cfg = config();
  if (!cfg) throw new Error("Azure Speech is not configured");
  if (voiceCache && Date.now() - voiceCache.at < 86_400_000) return voiceCache.voices;
  const res = await fetch(`https://${cfg.region}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
    headers: { "Ocp-Apim-Subscription-Key": cfg.key },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Azure voices ${res.status}`);
  const raw = (await res.json()) as {
    ShortName: string;
    DisplayName: string;
    Locale: string;
    LocaleName: string;
    Gender: string;
    VoiceType?: string;
    SecondaryLocaleList?: string[];
  }[];
  const voices = raw
    .filter((v) => v.Locale === "en-US" && (v.VoiceType ?? "Neural").startsWith("Neural"))
    .map((v) => ({
      id: v.ShortName,
      name: v.DisplayName,
      locale: v.Locale,
      localeName: v.LocaleName,
      gender: v.Gender,
      multilingual: /Multilingual/i.test(v.ShortName) || (v.SecondaryLocaleList?.length ?? 0) > 0,
    }))
    .sort((a, b) => a.localeName.localeCompare(b.localeName) || a.name.localeCompare(b.name));
  voiceCache = { at: Date.now(), voices };
  return voices;
}
