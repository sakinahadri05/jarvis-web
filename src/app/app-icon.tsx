import { ImageResponse } from "next/og";

// The Saki app icon (home screen, browser tab), drawn at any size.
// Full-bleed square: iOS and Android round the corners themselves.
// The mark stays inside the middle 60%, so Android's "maskable" crop never cuts it.
export function appIcon(size: number) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(160deg, #1d1d22 0%, #111113 70%)",
        }}
      >
        <div
          style={{
            width: size * 0.5,
            height: size * 0.5,
            borderRadius: "50%",
            border: `${Math.max(2, Math.round(size * 0.035))}px solid #a5adff`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#ececee",
            fontSize: size * 0.3,
            fontWeight: 600,
            letterSpacing: "-0.02em",
          }}
        >
          S
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
