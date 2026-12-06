import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PRIVACY_ROUTING } from "./openrouter";

// Image generation via OpenRouter (models with image output) + private Supabase Storage.

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
export const DEFAULT_IMAGE_MODEL = "google/gemini-3.1-flash-image";
export const IMAGE_BUCKET = "images";

export class ImageError extends Error {}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/** Generates one image and returns its bytes. */
export async function generateImage(prompt: string, signal?: AbortSignal) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new ImageError("OPENROUTER_API_KEY is not set on the server.");

  const res = await fetch(ENDPOINT, {
    method: "POST",
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90_000)]) : AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "Jarvis",
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL,
      modalities: ["image", "text"],
      provider: PRIVACY_ROUTING,
      messages: [{ role: "user", content: `Generate an image: ${prompt}` }],
    }),
  });

  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string };
    choices?: { message?: { images?: { image_url?: { url?: string } }[] } }[];
  };
  if (!res.ok) {
    throw new ImageError(`Image service error (${res.status})${json.error?.message ? `: ${json.error.message}` : ""}`);
  }

  const dataUrl = json.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  const match = dataUrl?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!match) throw new ImageError("The image model did not return an image. Try a different description.");

  const mime = match[1];
  if (!EXT[mime]) throw new ImageError(`Unsupported image type: ${mime}`);
  return { bytes: Buffer.from(match[2], "base64"), mime };
}

/** Saves an image under <userId>/ and returns the app URL that serves it. */
export async function saveImage(
  supabase: SupabaseClient,
  userId: string,
  image: { bytes: Buffer; mime: string },
) {
  const path = `${userId}/${crypto.randomUUID()}.${EXT[image.mime]}`;
  const { error } = await supabase.storage
    .from(IMAGE_BUCKET)
    .upload(path, image.bytes, { contentType: image.mime, upsert: false });
  if (error) throw new ImageError(`Could not save the image: ${error.message}`);
  return `/api/images/${path}`;
}
