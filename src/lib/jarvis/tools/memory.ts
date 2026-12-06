import { findMemoryId, loadMemories, MAX_MEMORIES, MAX_MEMORY_LENGTH } from "@/lib/jarvis/memory";
import type { JarvisTool } from "./types";

/** Markdown the chat renders as a small memory chip (see components/markdown.tsx). */
function chip(action: "saved" | "updated" | "forgotten", fact: string) {
  const label = fact.replace(/[[\]\n]/g, " ").trim();
  return `[${label}](memory:${action})`;
}

function clean(text: unknown) {
  return typeof text === "string" ? text.trim().replace(/\s+/g, " ").slice(0, MAX_MEMORY_LENGTH) : "";
}

export const rememberTool: JarvisTool = {
  name: "remember",
  statusText: "Saving to memory",
  description:
    "Save a lasting fact about the user to long-term memory (name, preferences, school, people, " +
    "projects, goals, important dates). Use it when the user tells you something worth knowing in " +
    "future chats, or asks you to remember something. One fact per call, written in third person " +
    "and self-contained, e.g. 'Sakina's math exam is on Friday 11 December 2026'. " +
    "Convert relative dates to absolute dates. Do not save small talk or things already remembered.",
  parameters: {
    type: "object",
    properties: {
      fact: { type: "string", description: "The fact to remember, one short sentence." },
    },
    required: ["fact"],
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const fact = clean(args.fact);
    if (!fact) return { data: { error: "The fact is empty." } };

    const existing = await loadMemories(ctx.supabase);
    if (existing.length >= MAX_MEMORIES) {
      return { data: { error: `Memory is full (${MAX_MEMORIES} facts). Ask the user to clean it up on the Memory page.` } };
    }
    if (existing.some((m) => m.content.toLowerCase() === fact.toLowerCase())) {
      return { data: { status: "Already remembered." } };
    }

    const { error } = await ctx.supabase.from("memories").insert({ user_id: ctx.userId, content: fact });
    if (error) return { data: { error: `Could not save: ${error.message}` } };
    return {
      data: { status: "Saved. Briefly confirm to the user that you will remember it." },
      display: chip("saved", fact),
    };
  },
};

export const updateMemoryTool: JarvisTool = {
  name: "update_memory",
  statusText: "Updating memory",
  description:
    "Change a fact you already remember when it is outdated or wrong (e.g. the exam moved to Monday). " +
    "Use the id shown in brackets in your memory list.",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string", description: "The memory id from your memory list, e.g. '3f2a9c1b'." },
      fact: { type: "string", description: "The corrected fact, one short sentence." },
    },
    required: ["id", "fact"],
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const fact = clean(args.fact);
    const id = typeof args.id === "string" ? await findMemoryId(ctx.supabase, args.id) : null;
    if (!id) return { data: { error: "No memory with that id." } };
    if (!fact) return { data: { error: "The fact is empty." } };

    const { error } = await ctx.supabase
      .from("memories")
      .update({ content: fact, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) return { data: { error: `Could not update: ${error.message}` } };
    return {
      data: { status: "Updated." },
      display: chip("updated", fact),
    };
  },
};

export const forgetTool: JarvisTool = {
  name: "forget",
  statusText: "Forgetting",
  description:
    "Delete a fact from long-term memory when the user asks you to forget it or it is no longer true. " +
    "Use the id shown in brackets in your memory list.",
  parameters: {
    type: "object",
    properties: {
      id: { type: "string", description: "The memory id from your memory list, e.g. '3f2a9c1b'." },
    },
    required: ["id"],
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const id = typeof args.id === "string" ? await findMemoryId(ctx.supabase, args.id) : null;
    if (!id) return { data: { error: "No memory with that id." } };

    const { data: row } = await ctx.supabase.from("memories").select("content").eq("id", id).maybeSingle();
    const { error } = await ctx.supabase.from("memories").delete().eq("id", id);
    if (error) return { data: { error: `Could not delete: ${error.message}` } };
    return {
      data: { status: "Forgotten." },
      display: chip("forgotten", (row?.content as string | undefined) ?? "a memory"),
    };
  },
};
