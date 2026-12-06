import type { Metadata } from "next";
import { Connections } from "@/components/connections";

export const metadata: Metadata = { title: "Connections · Jarvis" };

// Protected by src/proxy.ts; every API it calls checks the session itself.
export default function ConnectionsPage() {
  return <Connections />;
}
