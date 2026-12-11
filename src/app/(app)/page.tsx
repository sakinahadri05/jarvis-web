import { Dashboard } from "@/components/dashboard";

// Access control happens in src/proxy.ts (redirects to /login) and in each API route.
export default function Home() {
  return <Dashboard />;
}
