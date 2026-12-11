import type { MetadataRoute } from "next";

// Makes Saki installable ("Add to Home Screen"): own icon, opens full screen without browser bars.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Saki",
    short_name: "Saki",
    description: "Sakina's personal assistant",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#111113",
    theme_color: "#111113",
    icons: [
      { src: "/icon/192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
