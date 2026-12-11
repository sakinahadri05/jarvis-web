import { appIcon } from "./app-icon";

// apple-touch-icon: what iPhone shows after "Add to Home Screen".
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return appIcon(180);
}
