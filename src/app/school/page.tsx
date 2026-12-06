import type { Metadata } from "next";
import { SchoolView } from "@/components/school-view";

export const metadata: Metadata = { title: "School · Jarvis" };

// Protected by src/proxy.ts; /api/school checks the session itself.
export default function SchoolPage() {
  return <SchoolView />;
}
