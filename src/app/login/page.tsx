import type { Metadata } from "next";
import { LoginForm } from "@/components/login-form";
import { ThemeToggle } from "@/components/theme-toggle";

export const metadata: Metadata = { title: "Sign in · Saki" };

export default function LoginPage() {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <ThemeToggle className="fixed right-4 top-[calc(1rem+var(--safe-top))]" />
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <p className="hud-label">Personal assistant</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-[0.3em] text-accent">
            SAKI
          </h1>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
