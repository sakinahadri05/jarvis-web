import type { Metadata } from "next";
import { MemoryManager } from "@/components/memory-manager";

export const metadata: Metadata = { title: "Memory · Jarvis" };

// Protected by src/proxy.ts; data access is limited by Row Level Security.
export default function MemoryPage() {
  return <MemoryManager />;
}
