import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";

export const metadata: Metadata = { title: "Sign in · Jarvis" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <p className="hud-label">Personal assistant</p>
          <h1 className="glow-text mt-2 text-4xl font-semibold tracking-[0.3em] text-accent">
            JARVIS
          </h1>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
