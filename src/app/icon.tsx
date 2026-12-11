import { appIcon } from "./app-icon";

// /icon/192 and /icon/512: browser tab and the sizes the web app manifest asks for.
export function generateImageMetadata() {
  return [192, 512].map((size) => ({ id: String(size), size: { width: size, height: size }, contentType: "image/png" }));
}

export default async function Icon({ id }: { id: Promise<string> }) {
  return appIcon(Number(await id));
}
