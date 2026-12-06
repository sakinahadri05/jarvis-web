import "server-only";

// Minimal streaming client for the OpenRouter chat completions API.
// The API key is read here, on the server only.

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
export const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";

/**
 * Privacy: only route to providers that keep no copy of prompts (zero data retention)
 * and never use them for training. If a model has no such provider, the request fails
 * instead of silently falling back to one that stores data.
 * https://openrouter.ai/docs/features/provider-routing
 */
export const PRIVACY_ROUTING = { zdr: true, data_collection: "deny" } as const;

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export class OpenRouterError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

type StreamResult = { content: string; toolCalls: ToolCall[] };

/**
 * Streams one completion. Calls onText for every text chunk and returns the
 * full text plus any tool calls the model asked for.
 */
export async function streamCompletion(opts: {
  messages: ChatMessage[];
  tools?: unknown[];
  onText: (chunk: string) => void;
  signal?: AbortSignal;
}): Promise<StreamResult> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new OpenRouterError("OPENROUTER_API_KEY is not set on the server.");

  const res = await fetch(ENDPOINT, {
    method: "POST",
    signal: opts.signal,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "Jarvis",
      ...(process.env.APP_URL ? { "HTTP-Referer": process.env.APP_URL } : {}),
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL,
      messages: opts.messages,
      tools: opts.tools?.length ? opts.tools : undefined,
      provider: PRIVACY_ROUTING,
      stream: true,
    }),
  });

  if (!res.ok || !res.body) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      detail = body.error?.message ?? "";
    } catch {
      /* ignore */
    }
    throw new OpenRouterError(
      `AI service error (${res.status})${detail ? `: ${detail}` : ""}`,
      res.status,
    );
  }

  let content = "";
  const calls: ToolCall[] = [];
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      // Lines starting with ":" are keep-alive comments.
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") continue;

      let json: {
        error?: { message?: string };
        choices?: {
          delta?: {
            content?: string | null;
            tool_calls?: {
              index: number;
              id?: string;
              function?: { name?: string; arguments?: string };
            }[];
          };
        }[];
      };
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.error) throw new OpenRouterError(json.error.message ?? "AI stream error");

      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) {
        content += delta.content;
        opts.onText(delta.content);
      }
      for (const tc of delta.tool_calls ?? []) {
        const call = (calls[tc.index] ??= {
          id: "",
          type: "function",
          function: { name: "", arguments: "" },
        });
        if (tc.id) call.id = tc.id;
        if (tc.function?.name) call.function.name += tc.function.name;
        if (tc.function?.arguments) call.function.arguments += tc.function.arguments;
      }
    }
  }

  return { content, toolCalls: calls.filter(Boolean) };
}
