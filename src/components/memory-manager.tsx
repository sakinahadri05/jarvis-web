"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { ThemeToggle } from "./theme-toggle";

type Memory = { id: string; content: string; created_at: string; updated_at: string };

const MAX_LENGTH = 500;

async function fetchMemories(): Promise<{ data: Memory[]; error: string | null }> {
  const { data, error } = await createClient()
    .from("memories")
    .select("id, content, created_at, updated_at")
    .order("created_at", { ascending: false });
  return { data: (data ?? []) as Memory[], error: error ? "Could not load your memory." : null };
}

export function MemoryManager() {
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchMemories().then(({ data, error }) => {
      if (cancelled) return;
      setMemories(data);
      setError(error);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function reload() {
    const { data, error } = await fetchMemories();
    setMemories(data);
    setError(error);
  }

  // One fact per line. Bullets/numbers are stripped; headings (#), empty lines,
  // unfilled placeholders like [your name] and duplicates are skipped.
  async function add(e: FormEvent) {
    e.preventDefault();
    const known = new Set((memories ?? []).map((m) => m.content.toLowerCase()));
    const facts: string[] = [];
    let skipped = 0;
    for (const raw of draft.split(/\r?\n/)) {
      const line = raw
        .trim()
        .replace(/^([-*•]|\d+[.)])\s+/, "")
        .replace(/\s+/g, " ")
        .slice(0, MAX_LENGTH);
      if (!line || line.startsWith("#")) continue;
      if (/\[[^\]]*\]/.test(line) || known.has(line.toLowerCase())) {
        skipped++;
        continue;
      }
      known.add(line.toLowerCase());
      facts.push(line);
    }
    if (facts.length === 0) {
      setNotice(skipped ? `Nothing added: ${skipped} line(s) were empty placeholders or already known.` : null);
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await createClient()
      .from("memories")
      .insert(facts.map((content) => ({ content })));
    setBusy(false);
    if (error) return setError("Could not save that.");
    setDraft("");
    setNotice(
      `Added ${facts.length} ${facts.length === 1 ? "fact" : "facts"}` +
        (skipped ? `, skipped ${skipped} (unfilled placeholders or already known).` : "."),
    );
    reload();
  }

  async function saveEdit(id: string) {
    const content = editText.trim().replace(/\s+/g, " ");
    if (!content) return;
    setBusy(true);
    const { error } = await createClient()
      .from("memories")
      .update({ content, updated_at: new Date().toISOString() })
      .eq("id", id);
    setBusy(false);
    if (error) return setError("Could not update that.");
    setEditingId(null);
    reload();
  }

  async function remove(id: string) {
    setMemories((list) => list?.filter((m) => m.id !== id) ?? null);
    const { error } = await createClient().from("memories").delete().eq("id", id);
    if (error) {
      setError("Could not delete that.");
      reload();
    }
  }

  async function removeAll() {
    if (!memories?.length) return;
    if (!window.confirm(`Delete all ${memories.length} memories? Saki will forget everything about you. This cannot be undone.`)) return;
    setBusy(true);
    const { error } = await createClient()
      .from("memories")
      .delete()
      .in("id", memories.map((m) => m.id));
    setBusy(false);
    if (error) setError("Could not delete everything.");
    reload();
  }

  const filtered = (memories ?? []).filter((m) =>
    m.content.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-3 sm:p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="logo text-xl">
            SAKI
          </Link>
          <span className="hud-label">Memory</span>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link
            href="/"
            className="rounded-lg border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
          >
            ← Back to chat
          </Link>
        </div>
      </header>

      <section className="hud-panel p-4 sm:p-5">
        <h1 className="text-lg font-medium">What Saki knows about you</h1>
        <p className="mt-1 text-sm text-muted">
          Saki reads these facts at the start of every chat and adds to them when you tell
          something worth remembering, or when you say &quot;remember that...&quot;. You can change or
          delete anything here.
        </p>

        <form onSubmit={add} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
          <textarea
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setNotice(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            rows={2}
            placeholder={"Add a fact, e.g. I prefer short answers\n(paste many at once: one fact per line)"}
            className="max-h-80 min-h-[3.25rem] min-w-0 flex-1 resize-y rounded-lg border border-line bg-inset px-3 py-2.5 text-base outline-none field-sizing-content focus:border-accent/60"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            className="rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-on-accent transition-[opacity,transform] hover:opacity-90 active:scale-[0.97] disabled:opacity-40"
          >
            {draft.split(/\r?\n/).filter((l) => l.trim()).length > 1 ? "Add all" : "Add"}
          </button>
        </form>
        <p className="mt-1.5 text-xs text-muted/70">
          One fact per line · Ctrl + Enter to add · lines still containing [placeholders] are skipped
        </p>
        {notice && <p className="mt-2 text-sm text-accent">{notice}</p>}
      </section>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}

      <section className="hud-panel p-2 sm:p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5">
          <h2 className="hud-label">
            {memories ? `${memories.length} ${memories.length === 1 ? "fact" : "facts"}` : "Loading"}
          </h2>
          {memories && memories.length > 5 && (
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              className="w-40 rounded-md border border-line bg-inset px-2 py-1 text-sm outline-none focus:border-accent/60"
            />
          )}
        </div>

        {memories === null ? (
          <div className="space-y-2 p-2" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-fill" />
            ))}
          </div>
        ) : memories.length === 0 ? (
          <p className="px-2 py-6 text-center text-sm text-muted">
            Nothing yet. Tell Saki about yourself in the chat, e.g. &quot;My name is ... and I go to ...&quot;.
          </p>
        ) : (
          <ul className="divide-y divide-line-soft">
            {filtered.map((m) => (
              <li key={m.id} className="group flex items-start gap-3 px-2 py-2.5">
                {editingId === m.id ? (
                  <form
                    className="flex min-w-0 flex-1 gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveEdit(m.id);
                    }}
                  >
                    <input
                      autoFocus
                      value={editText}
                      maxLength={MAX_LENGTH}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => e.key === "Escape" && setEditingId(null)}
                      className="min-w-0 flex-1 rounded-md border border-accent/40 bg-inset px-2 py-1.5 text-sm outline-none"
                    />
                    <button type="submit" disabled={busy} className="text-sm text-accent hover:underline">
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="text-sm text-muted hover:underline">
                      Cancel
                    </button>
                  </form>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm">{m.content}</p>
                      <p className="mt-0.5 text-xs text-muted/70">
                        {new Date(m.updated_at ?? m.created_at).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
                      <button
                        onClick={() => {
                          setEditingId(m.id);
                          setEditText(m.content);
                        }}
                        className="rounded px-2 py-1 text-xs text-muted hover:bg-fill hover:text-foreground"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => remove(m.id)}
                        className="rounded px-2 py-1 text-xs text-muted hover:bg-red-500/10 hover:text-danger"
                      >
                        Delete
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
            {filtered.length === 0 && (
              <li className="px-2 py-4 text-sm text-muted">No facts match &quot;{query}&quot;.</li>
            )}
          </ul>
        )}

        {memories && memories.length > 0 && (
          <div className="flex justify-end px-2 pt-2">
            <button
              onClick={removeAll}
              disabled={busy}
              className="text-xs text-muted transition-colors hover:text-danger"
            >
              Delete all memories
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
