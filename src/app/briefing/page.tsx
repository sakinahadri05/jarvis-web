import type { Metadata } from "next";
import { BriefingScreen } from "@/components/briefing-screen";

export const metadata: Metadata = { title: "Briefing · Saki" };

// Access control happens in src/proxy.ts (redirects to /login) and in the API routes.
export default function BriefingPage() {
  return <BriefingScreen />;
}
