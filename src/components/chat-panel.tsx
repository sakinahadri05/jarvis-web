"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { ChatEvent } from "@/lib/jarvis/events";
import type { Coords } from "./use-location";
import { Markdown } from "./markdown";
import { PlusIcon } from "./icons";

type Message = { id: string; role: "user" | "assistant"; content: string };
type Conversation = { id: string; title: string; updated_at: string };

const ACTIVE_KEY = "jarvis.activeConversation";

async function fetchConversations(): Promise<Conversation[]> {
  const { data } = await createClient()
    .from("conversations")
    .select("id, title, updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  return (data ?? []) as Conversation[];
}

export function ChatPanel({ coords, sidebarTop }: { coords?: Coords; sidebarTop: ReactNode }) {
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [toolStatus, setToolStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // "/?ask=...&send=1" sends the question right away (used by the briefing screen).
  const autoSendRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const loadConversations = useCallback(async () => {
    const list = await fetchConversations();
    setConversations(list);
    return list;
  }, []);

  const openConversation = useCallback(async (id: string) => {
    abortRef.current?.abort();
    setActiveId(id);
    setError(null);
    setShowHistory(false);
    localStorage.setItem(ACTIVE_KEY, id);
    setLoadingHistory(true);
    const { data, error } = await createClient()
      .from("messages")
      .select("id, role, content")
      .eq("conversation_id", id)
      .order("created_at", { ascending: true });
    setLoadingHistory(false);
    if (error) {
      setError("Could not load this conversation.");
      return;
    }
    setMessages((data ?? []) as Message[]);
  }, []);

  function newConversation() {
    abortRef.current?.abort();
    setActiveId(null);
    setMessages([]);
    setError(null);
    setShowHistory(false);
    localStorage.removeItem(ACTIVE_KEY);
    inputRef.current?.focus();
  }

  async function deleteConversation(c: Conversation) {
    if (!window.confirm(`Delete "${c.title}"?\n\nThe chat and its images are deleted permanently.`)) return;
    setDeletingId(c.id);
    setError(null);
    try {
      const res = await fetch(`/api/conversations/${c.id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Could not delete the chat.");
      }
      setConversations((list) => list.filter((x) => x.id !== c.id));
      if (c.id === activeId) newConversation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the chat.");
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteAllConversations() {
    if (
      !window.confirm(
        `Delete all ${conversations.length} chats?\n\nAll messages and generated images are deleted permanently. Your memory stays.`,
      )
    )
      return;
    setDeletingId("all");
    setError(null);
    try {
      const res = await fetch("/api/conversations", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Could not delete the chats.");
      }
      setConversations([]);
      newConversation();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the chats.");
      loadConversations();
    } finally {
      setDeletingId(null);
    }
  }

  // On first load: fetch the list and reopen the last conversation.
  // "/?ask=..." (from the School page) starts a new chat with that question ready to send.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const ask = params.get("ask")?.trim().slice(0, 2000);
    autoSendRef.current = Boolean(ask) && params.get("send") === "1";
    fetchConversations().then((list) => {
      if (cancelled) return;
      setConversations(list);
      if (ask) {
        window.history.replaceState(null, "", "/");
        localStorage.removeItem(ACTIVE_KEY);
        setInput(ask);
        inputRef.current?.focus();
        return;
      }
      const last = localStorage.getItem(ACTIVE_KEY);
      if (last && list.some((c) => c.id === last)) openConversation(last);
    });
    return () => {
      cancelled = true;
    };
  }, [openConversation]);

  // Other dashboard widgets (e.g. the briefing) can open a chat here.
  useEffect(() => {
    function onOpen(e: Event) {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id !== "string") return;
      loadConversations();
      openConversation(id);
    }
    window.addEventListener("jarvis:open-conversation", onOpen);
    return () => window.removeEventListener("jarvis:open-conversation", onOpen);
  }, [loadConversations, openConversation]);

  useEffect(() => {
    if (autoSendRef.current && input) {
      autoSendRef.current = false;
      formRef.current?.requestSubmit();
    }
  }, [input]);

  // Keep the newest message in view.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight });
  }, [messages, toolStatus]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || streaming) return;

    setInput("");
    setError(null);
    setStreaming(true);
    const assistantId = crypto.randomUUID();
    setMessages((m) => [
      ...m,
      { id: crypto.randomUUID(), role: "user", content: text },
      { id: assistantId, role: "assistant", content: "" },
    ]);

    const controller = new AbortController();
    abortRef.current = controller;
    const appendText = (value: string) =>
      setMessages((m) =>
        m.map((msg) => (msg.id === assistantId ? { ...msg, content: msg.content + value } : msg)),
      );

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          conversationId: activeId,
          message: text,
          coords,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 401) router.replace("/login");
        throw new Error(data.error ?? `Request failed (${res.status})`);
      }

      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as ChatEvent;
          if (event.type === "meta") {
            setActiveId(event.conversationId);
            localStorage.setItem(ACTIVE_KEY, event.conversationId);
          } else if (event.type === "text") {
            setToolStatus(null);
            appendText(event.value);
          } else if (event.type === "tool") {
            setToolStatus(event.status);
          } else if (event.type === "error") {
            throw new Error(event.message);
          }
        }
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
        // Drop an empty assistant bubble.
        setMessages((m) => m.filter((msg) => msg.id !== assistantId || msg.content));
      }
    } finally {
      setStreaming(false);
      setToolStatus(null);
      abortRef.current = null;
      loadConversations();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  const history = (
    <section className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
      <h2 className="rail-label">Chats</h2>
      <ul className="min-h-0 min-w-0 flex-1 space-y-px overflow-y-auto">
        {conversations.length === 0 && <li className="px-2.5 py-2 text-sm text-muted">No conversations yet.</li>}
        {conversations.map((c) => (
          <li
            key={c.id}
            className={`group flex items-center rounded-lg transition-colors ${
              c.id === activeId ? "bg-fill-strong" : "hover:bg-fill"
            }`}
          >
            <button
              onClick={() => openConversation(c.id)}
              title={c.title}
              className={`block min-w-0 flex-1 truncate px-2.5 py-1.5 text-left text-sm ${
                c.id === activeId ? "text-foreground" : "text-muted group-hover:text-foreground"
              }`}
            >
              {c.title}
            </button>
            <button
              onClick={() => deleteConversation(c)}
              disabled={deletingId === c.id}
              aria-label={`Delete conversation: ${c.title}`}
              title="Delete chat"
              className="mr-1 shrink-0 rounded px-1.5 py-1 text-xs text-muted opacity-100 transition-[opacity,color] hover:text-danger focus-visible:opacity-100 disabled:opacity-40 sm:opacity-0 sm:group-hover:opacity-100"
            >
              {deletingId === c.id ? "..." : "✕"}
            </button>
          </li>
        ))}
      </ul>
      {conversations.length > 1 && (
        <button
          onClick={deleteAllConversations}
          disabled={deletingId !== null}
          className="mt-1 self-start px-2.5 py-1 text-xs text-muted transition-colors hover:text-danger disabled:opacity-40"
        >
          Delete all chats
        </button>
      )}
    </section>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 md:grid md:grid-cols-[260px_minmax(0,1fr)] md:gap-5">
      {/* Phone: a compact strip above the chat. Desktop: the full left rail. */}
      <aside className="flex min-w-0 shrink-0 flex-col gap-3 md:min-h-0 md:shrink md:gap-5">
        <div className="flex gap-2">
          <button
            onClick={newConversation}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-line py-2 text-sm text-foreground transition-colors hover:bg-fill"
          >
            <PlusIcon className="size-4" />
            New chat
          </button>
          <button
            onClick={() => setShowHistory((v) => !v)}
            className="flex-1 rounded-lg border border-line py-2 text-sm text-muted transition-colors hover:bg-fill hover:text-foreground md:hidden"
            aria-expanded={showHistory}
          >
            {showHistory ? "Hide chats" : "Chats"}
          </button>
        </div>
        <div className={`${showHistory ? "flex max-h-48" : "hidden"} min-h-0 min-w-0 md:flex md:max-h-none md:flex-1 md:order-last`}>
          {history}
        </div>
        {sidebarTop}
      </aside>

      <section className="hud-panel flex min-h-[22rem] flex-1 flex-col md:min-h-0">
        <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
          {loadingHistory ? (
            <p className="text-sm text-muted">Loading conversation...</p>
          ) : messages.length === 0 ? (
            <EmptyState onPick={(t) => { setInput(t); inputRef.current?.focus(); }} />
          ) : (
            messages.map((m) => <Bubble key={m.id} message={m} />)
          )}
          {streaming && toolStatus && (
            <p className="flex items-center gap-2 text-sm text-accent">
              <span className="pulse-dot size-1.5 rounded-full bg-accent" />
              {toolStatus}...
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
        </div>

        <form ref={formRef} onSubmit={send} className="border-t border-line-soft p-3">
          <div className="flex items-end gap-2 rounded-xl border border-line bg-inset p-2 focus-within:border-accent/50">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={4000}
              placeholder="Ask Saki..."
              className="max-h-40 min-h-[2.5rem] flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none field-sizing-content placeholder:text-muted/70"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent transition-[opacity,transform] hover:opacity-90 active:scale-[0.97] disabled:opacity-40"
            >
              {streaming ? "..." : "Send"}
            </button>
          </div>
          <p className="mt-1.5 hidden px-1 text-xs text-muted/70 sm:block">
            Enter to send · Shift + Enter for a new line
          </p>
        </form>
      </section>
    </div>
  );
}

function Bubble({ message }: { message: Message }) {
  const isUser = message.role === "user";
  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`min-w-0 break-words rounded-2xl px-4 py-2.5 text-[0.95rem] leading-relaxed ${
          isUser
            ? "max-w-[85%] whitespace-pre-wrap rounded-br-md bg-accent/15 text-foreground"
            : "w-full max-w-[min(100%,48rem)] rounded-bl-md border border-line-soft bg-fill"
        }`}
      >
        {!message.content ? (
          <span className="pulse-dot text-accent">▍</span>
        ) : isUser ? (
          message.content
        ) : (
          <Markdown>{message.content}</Markdown>
        )}
      </div>
    </div>
  );
}

const SUGGESTIONS = ["What's the weather like today?", "Plan my evening in three steps", "Tell me something interesting"];

function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 py-10 text-center">
      <div>
        <p className="text-2xl font-light text-accent">How can I help?</p>
        <p className="mt-1 text-sm text-muted">Ask me anything, or try one of these.</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => onPick(s)}
            className="rounded-full border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
