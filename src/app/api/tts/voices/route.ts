import { getUser } from "@/lib/supabase/server";
import { azureConfigured, DEFAULT_AZURE_VOICE, listVoices } from "@/lib/jarvis/tts";

// GET -> { configured, defaultVoice, voices[] } with every Azure neural voice.
export async function GET() {
  const { user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (!azureConfigured()) return Response.json({ configured: false, voices: [] });
  try {
    return Response.json({ configured: true, defaultVoice: DEFAULT_AZURE_VOICE, voices: await listVoices() });
  } catch (err) {
    console.error("[tts voices]", err instanceof Error ? err.message : err);
    return Response.json({ configured: true, voices: [], error: "Could not load the voices." }, { status: 502 });
  }
}
