import { getUser } from "@/lib/supabase/server";
import { buildSystemPrompt, resolveTimeZone } from "@/lib/jarvis/persona";
import { loadMemories, memoriesForPrompt } from "@/lib/jarvis/memory";
import { streamCompletion, type ChatMessage } from "@/lib/jarvis/openrouter";
import { getTool, runTool, toolDefinitions } from "@/lib/jarvis/tools";
import type { ChatEvent } from "@/lib/jarvis/events";
import { isValidCoords, type Coords } from "@/lib/weather";

// Image generation can take a while.
export const maxDuration = 120;

const MAX_MESSAGE_LENGTH = 4000;
const HISTORY_LIMIT = 30;
const MAX_TOOL_ROUNDS = 4;

type Body = {
  conversationId?: unknown;
  message?: unknown;
  coords?: unknown;
  timeZone?: unknown;
};

export async function POST(request: Request) {
  // 1. Authentication: reject requests without a valid session.
  const { supabase, user } = await getUser();
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  // 2. Validate input.
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return Response.json({ error: "Message is empty" }, { status: 400 });
  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: "Message is too long" }, { status: 400 });
  }
  const coords: Coords | undefined = isValidCoords(body.coords) ? body.coords : undefined;
  const timeZone = typeof body.timeZone === "string" ? body.timeZone : undefined;

  // 3. Find or create the conversation (RLS makes sure it belongs to this user).
  let conversationId = typeof body.conversationId === "string" ? body.conversationId : null;
  if (conversationId) {
    const { data } = await supabase
      .from("conversations")
      .select("id")
      .eq("id", conversationId)
      .maybeSingle();
    if (!data) return Response.json({ error: "Conversation not found" }, { status: 404 });
  } else {
    const title = message.length > 60 ? message.slice(0, 57).trimEnd() + "..." : message;
    const { data, error } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title })
      .select("id")
      .single();
    if (error || !data) {
      return Response.json({ error: "Could not create conversation" }, { status: 500 });
    }
    conversationId = data.id as string;
  }

  // 4. Load recent history, then store the new user message.
  const { data: historyRows } = await supabase
    .from("messages")
    .select("role, content")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  const history = (historyRows ?? []).reverse() as { role: "user" | "assistant"; content: string }[];

  const { error: insertError } = await supabase
    .from("messages")
    .insert({ conversation_id: conversationId, user_id: user.id, role: "user", content: message });
  if (insertError) {
    return Response.json({ error: "Could not save message" }, { status: 500 });
  }

  const memories = await loadMemories(supabase);
  const memory = memoriesForPrompt(memories, resolveTimeZone(timeZone));

  const messages: ChatMessage[] = [
    { role: "system", content: buildSystemPrompt({ now: new Date(), timeZone, memory }) },
    ...history.map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
    { role: "user", content: message },
  ];

  // 5. Stream the answer, running tools when the model asks for them.
  const encoder = new TextEncoder();
  const convId = conversationId;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          /* client disconnected */
        }
      };
      send({ type: "meta", conversationId: convId });

      let answer = "";
      try {
        for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
          const lastRound = round === MAX_TOOL_ROUNDS;
          const result = await streamCompletion({
            messages,
            tools: lastRound ? undefined : toolDefinitions(),
            signal: request.signal,
            onText: (chunk) => {
              answer += chunk;
              send({ type: "text", value: chunk });
            },
          });

          if (result.toolCalls.length === 0) break;

          messages.push({
            role: "assistant",
            content: result.content || null,
            tool_calls: result.toolCalls,
          });
          for (const call of result.toolCalls) {
            const tool = getTool(call.function.name);
            send({
              type: "tool",
              name: call.function.name,
              status: tool?.statusText ?? `Running ${call.function.name}`,
            });
            const { output, display } = await runTool(call.function.name, call.function.arguments, {
              userId: user.id,
              coords,
              timeZone: resolveTimeZone(timeZone),
              supabase,
            });
            messages.push({ role: "tool", tool_call_id: call.id, content: output });
            // Some tools (e.g. images) show their result directly in the chat.
            if (display) {
              const block = `${answer && !answer.endsWith("\n\n") ? "\n\n" : ""}${display}\n\n`;
              answer += block;
              send({ type: "text", value: block });
            }
          }
          // Separate text written before and after a tool call.
          if (result.content && !answer.endsWith("\n")) {
            answer += "\n\n";
            send({ type: "text", value: "\n\n" });
          }
        }

        if (answer.trim()) {
          await supabase.from("messages").insert({
            conversation_id: convId,
            user_id: user.id,
            role: "assistant",
            content: answer.trim(),
          });
        }
        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", convId);
        send({ type: "done" });
      } catch (err) {
        if (request.signal.aborted) {
          // Client left: keep what was written so far.
          if (answer.trim()) {
            await supabase.from("messages").insert({
              conversation_id: convId,
              user_id: user.id,
              role: "assistant",
              content: answer.trim(),
            });
          }
        } else {
          console.error("[chat]", err);
          send({
            type: "error",
            message: err instanceof Error ? err.message : "Something went wrong.",
          });
        }
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
