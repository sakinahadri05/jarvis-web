import { ensureBriefing } from "@/lib/jarvis/briefing";
import type { JarvisTool } from "./types";

export const briefingTool: JarvisTool = {
  name: "get_morning_briefing",
  statusText: "Preparing your briefing",
  description:
    "Get today's morning briefing (weather, today's calendar, school deadlines and exams). It is written once per day " +
    "and saved as its own chat. Use it when the user asks for their briefing, 'what's my day', 'what's up today'. " +
    "Set refresh=true only if the user asks for an updated one. Show the briefing text as it is.",
  parameters: {
    type: "object",
    properties: { refresh: { type: "boolean", description: "Write a fresh briefing instead of today's saved one." } },
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const b = await ensureBriefing(ctx.supabase, ctx.userId, ctx.timeZone, { force: args.refresh === true });
    return { data: { day: b.day, briefing: b.content, written_at: b.createdAt } };
  },
};
