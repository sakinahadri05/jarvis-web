import { AppHeader } from "@/components/app-header";

// Pages with the shared header (chat, school, memory, connections). Briefing and login stand alone.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="safe-top sticky top-0 z-30 border-b border-line-soft bg-background/85 backdrop-blur">
        <div className="mx-auto w-full max-w-6xl px-3 sm:px-5">
          <AppHeader />
        </div>
      </div>
      {children}
    </>
  );
}
