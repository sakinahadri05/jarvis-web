// Events the chat API streams to the browser, one JSON object per line.
export type ChatEvent =
  | { type: "meta"; conversationId: string }
  | { type: "text"; value: string }
  | { type: "tool"; name: string; status: string }
  | { type: "error"; message: string }
  | { type: "done" };
