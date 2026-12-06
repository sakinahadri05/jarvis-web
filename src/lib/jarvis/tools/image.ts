import { generateImage, saveImage } from "@/lib/jarvis/images";
import type { JarvisTool } from "./types";

export const imageTool: JarvisTool = {
  name: "generate_image",
  statusText: "Creating the image",
  description:
    "Create a new image from a text description (illustrations, photos, art, logos, scenes). " +
    "Use it whenever the user asks you to draw, generate, create or show a picture of something. " +
    "The image is shown to the user automatically.",
  parameters: {
    type: "object",
    properties: {
      prompt: {
        type: "string",
        description:
          "Detailed English description of the image: subject, setting, style, colors, mood, composition.",
      },
    },
    required: ["prompt"],
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const prompt = typeof args.prompt === "string" ? args.prompt.trim().slice(0, 2000) : "";
    if (!prompt) return { data: { error: "A prompt is required." } };

    const image = await generateImage(prompt);
    const url = await saveImage(ctx.supabase, ctx.userId, image);
    const alt = prompt.replace(/[\[\]\n]/g, " ").slice(0, 120);
    return {
      data: {
        status: "Image created and already shown to the user above your reply.",
        instruction: "Do not include the image link or markdown. Add at most one short sentence.",
      },
      display: `![${alt}](${url})`,
    };
  },
};
