import { getUser } from "@/lib/supabase/server";
import { azureConfigured, DEFAULT_AZURE_VOICE, MAX_TTS_CHARS, synthesize } from "@/lib/jarvis/tts";

// POST { text, voice?, rate? } -> audio/mpeg spoken by an Azure neural voice.
// 501 when Azure is not set up, so the app falls back to the device's own voices.
export async function POST(request: Request) {
  const { user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (!azureConfigured()) return Response.json({ error: "Azure Speech is not configured" }, { status: 501 });

  const body = (await request.json().catch(() => ({}))) as { text?: unknown; voice?: unknown; rate?: unknown };
  const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TTS_CHARS) : "";
  if (!text) return Response.json({ error: "No text" }, { status: 400 });
  const voice = typeof body.voice === "string" && /^[A-Za-z]{2,3}-[A-Za-z]{2,4}(-[A-Za-z]+)?-[A-Za-z0-9:]+Neural$/.test(body.voice)
    ? body.voice
    : DEFAULT_AZURE_VOICE;
  const rate = typeof body.rate === "number" && Number.isFinite(body.rate) ? body.rate : 1;

  try {
    const audio = await synthesize(text, voice, rate);
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" } });
  } catch (err) {
    console.error("[tts]", err instanceof Error ? err.message : err);
    return Response.json({ error: "Could not create the audio." }, { status: 502 });
  }
}
