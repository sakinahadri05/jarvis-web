"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { SUPABASE_CONFIGURED } from "@/lib/env";

// Login only: Jarvis is a single-user app. Create the account once in the
// Supabase dashboard (Authentication -> Users -> Add user).
export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { error } = await createClient().auth.signInWithPassword({ email, password });
      if (error) {
        setError(error.message);
        setBusy(false);
        return;
      }
      router.replace("/");
      router.refresh();
    } catch {
      setError("Could not reach the login server. Check your internet connection and Supabase URL.");
      setBusy(false);
    }
  }

  if (!SUPABASE_CONFIGURED) {
    return (
      <div className="hud-panel space-y-2 p-6 text-sm">
        <p className="font-medium text-accent">Setup needed</p>
        <p className="text-muted">
          Supabase isn&apos;t configured yet. Put your real <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> into <code>.env.local</code>, save, and restart{" "}
          <code>npm run dev</code>.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="hud-panel space-y-4 p-6">
      <label className="block">
        <span className="hud-label">Email</span>
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2.5 text-base outline-none focus:border-accent/60"
        />
      </label>

      <label className="block">
        <span className="hud-label">Password</span>
        <input
          type="password"
          required
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2.5 text-base outline-none focus:border-accent/60"
        />
      </label>

      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-lg bg-accent py-2.5 font-medium text-black transition-[opacity,transform] hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
      >
        {busy ? "One moment..." : "Sign in"}
      </button>
    </form>
  );
}
