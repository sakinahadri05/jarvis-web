import "server-only";

/** Vercel Cron sends "Authorization: Bearer <CRON_SECRET>". Returns an error response, or null if allowed. */
export function checkCron(request: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}
