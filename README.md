# Jarvis (v1)

A personal daily-life AI assistant web app. v1 has login, a chat with the AI (with saved history), and a weather widget.

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Supabase (auth + database) · OpenRouter (AI) · Open-Meteo (weather, no key)

## Setup

### 1. Install

```bash
npm install
```

### 2. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and create a new project (free tier is enough).
2. **Run the migration:** in the dashboard, open **SQL Editor -> New query**, paste the contents of
   [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) and click **Run**.
   This creates the `conversations` and `messages` tables with Row Level Security.
   Then do the same, in order, with [`0002_images.sql`](supabase/migrations/0002_images.sql) (private image storage),
   [`0003_memories.sql`](supabase/migrations/0003_memories.sql) (long-term memory),
   [`0004_moodle_bridge.sql`](supabase/migrations/0004_moodle_bridge.sql) (mailbox for Moodle data) and
   [`0005_school_sources.sql`](supabase/migrations/0005_school_sources.sql) (mailbox for several sources: Moodle + Teams).
3. **Create your account** (the app has no sign-up page, it's just for you):
   **Authentication -> Users -> Add user -> Create new user**, enter your email and a password,
   and tick **Auto Confirm User**.
4. **Block other sign-ups:** **Authentication -> Sign In / Providers**, turn off
   **"Allow new users to sign up"**.
5. Under **Authentication -> URL Configuration** set the Site URL to `http://localhost:3000`
   (later: your real domain).
6. Copy **Project URL** and the **anon / publishable key** from **Project Settings -> API**.

### 3. Get an OpenRouter key

Create a key at [openrouter.ai/keys](https://openrouter.ai/keys). Setting a small credit limit on the key is a good idea.

### 4. Fill `.env.local`

```bash
cp .env.example .env.local
```

Then put your values into `.env.local`:

| Variable | What |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key (public by design, protected by RLS) |
| `OPENROUTER_API_KEY` | OpenRouter key. **Server only.** Never give it a `NEXT_PUBLIC_` prefix. |
| `OPENROUTER_MODEL` | Optional. Default `anthropic/claude-haiku-5.5`. Must support tool calling. |
| `OPENROUTER_IMAGE_MODEL` | Optional. Default `google/gemini-3.1-flash-image`. OpenRouter requires at least $1 credit for image output. |
| `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Optional. Azure AI Speech key + region (e.g. `switzerlandnorth`) for natural read-aloud voices. Without them the device voices are used. **Server only.** |
| `ICLOUD_USERNAME` | Optional, Apple Calendar: your Apple ID e-mail. |
| `ICLOUD_APP_PASSWORD` | Optional, Apple Calendar: an **app-specific password** (appleid.apple.com → Sign-In and Security). **Server only.** |
| `ICLOUD_DEFAULT_CALENDAR` | Optional, name of the calendar new events go into. Default: the first one. |
| `DEFAULT_CITY` | Weather fallback if the browser location is denied. Default `Zurich`. |
| `APP_URL` | Optional, your deployed URL. |

### 5. Run

```bash
npm run dev
```

Open http://localhost:3000, sign in with the account from step 2, and start chatting.

> Changed `.env.local`? Stop the dev server (Ctrl+C) and run `npm run dev` again: `NEXT_PUBLIC_` values are only read at startup.

## How it works

```
src/
  proxy.ts                    Runs before every request: refreshes the session, sends logged-out users to /login
  app/
    page.tsx                  Dashboard (protected)
    login/page.tsx            Sign in / sign up
    api/chat/route.ts         Chat: auth check -> save message -> OpenRouter (streaming + tools) -> save answer
    api/weather/route.ts      Weather for the widget (auth required)
    api/school/route.ts       School data (Lehre + BM) for /school and the dashboard
    api/connections/          Bridge status and ingest keys
  components/                 Dashboard, chat panel, weather widget, login form
  lib/
    supabase/                 Supabase clients (browser, server, proxy)
    jarvis/
      persona.ts              <- Jarvis's personality and language rule. Edit this to change how he talks.
      openrouter.ts           Streaming OpenRouter client (server only, reads the API key)
      events.ts               Event format streamed from /api/chat to the browser
      tools/                  Tools Jarvis can call. One file per tool, registered in tools/index.ts
    weather/                  Open-Meteo client
supabase/migrations/          SQL for the database
```

**Security**
- The OpenRouter key is only read in `lib/jarvis/openrouter.ts`, which is `server-only`. The browser only talks to `/api/chat`.
- `/api/chat` and `/api/weather` check the session themselves (not only the proxy).
- Row Level Security makes sure each user can only read and write their own conversations, messages, memories and images.
- **AI privacy:** every OpenRouter request uses `provider: { zdr: true, data_collection: "deny" }`
  (`PRIVACY_ROUTING` in `lib/jarvis/openrouter.ts`): only providers with zero data retention that never train on prompts.
  If you switch to a model without such a provider, requests fail instead of falling back.
- **Deleting:** chats can be deleted one by one or all at once (messages + generated images). Memories are managed on `/memory`.

### School (Moodle + Teams bridge)

Two Claude scheduled tasks read school data with the user's own Chrome session and POST it to Jarvis:

| Source | Area | Agent | Supabase function |
|---|---|---|---|
| `moodle` | Lehre (apprenticeship modules) | existing Moodle agent (also writes the "Moodle Aufgaben" artifact) | `ingest_moodle_snapshot` |
| `teams` | BM (Berufsmaturität) | Teams agent: Teams assignments + OneNote class notebooks | `ingest_school_snapshot` (`p_source: "teams"`) |

Direct Microsoft Graph access is not possible: the school tenant requires admin consent for every app.

On **Connections** (`/connections`) each source gets its own secret ingest key (stored as a SHA-256 hash; it can only
drop data in, never read). The page shows the text for the scheduled task, including the full Teams agent prompt.
A run marked `"ok": false` only updates the status; the content stays from the last good run.

**School** (`/school`) shows exams with countdown, tasks by state (overdue / open / done) with details, the history,
and "Discuss with Jarvis" buttons (they open a new chat via `/?ask=...`). Jarvis answers school questions with the
`get_school_tasks` tool (both areas, or one with `area`).

### Apple Calendar (iCloud CalDAV)

With `ICLOUD_USERNAME` + `ICLOUD_APP_PASSWORD` set, Jarvis reads all iCloud calendars (`get_calendar_events`,
recurring events expanded) and can add events (`create_calendar_event`, times in the browser's time zone).
The dashboard shows today and the next two days; `/connections` shows the status and setup steps.
Code: `src/lib/jarvis/calendar.ts` (CalDAV via `tsdav`, small iCalendar parser), API route `/api/calendar`.
Revoke the app-specific password on appleid.apple.com to cut access at any time.

**School → calendar:** upcoming exams and open submissions (Moodle + Teams, no plain homework) are mirrored as
all-day events with a reminder into a separate calendar **"Schule (Jarvis)"** (created automatically). Stable UIDs:
a sync creates new entries, updates changed ones and removes done ones; it only ever touches its own events.
It runs when you open Jarvis (at most once an hour), via the "Sync" button on `/school`, or when you ask Jarvis
(`sync_school_calendar`). Code: `src/lib/jarvis/school-calendar.ts`, route `POST /api/calendar/school-sync`.

### Morning briefing

Every morning (Vercel Cron `/api/cron/briefing`, 05:00 UTC = 06:00-07:00 in Zurich, Hobby crons fire within the hour)
Jarvis writes a short briefing from real data: weather (`DEFAULT_CITY`), today's Apple Calendar events (without the
school calendar), and school (overdue submissions, deadlines in the next 3 days, exams in the next 14 days with a
study tip). It is stored in `briefings` (migration `0006_briefings.sql`) and posted as a chat "☀️ Briefing · <day>",
so you can ask follow-up questions. The dashboard shows it at the top; if the cron has not run yet, opening the
dashboard writes it. "Refresh" writes a fresh one; in the chat ask "what's my briefing?" (`get_morning_briefing`).
Code: `src/lib/jarvis/briefing.ts`. Optional env: `BRIEFING_TIME_ZONE` (default `Europe/Zurich`).

### Adding a new tool (later: reminders, email)

1. Create `src/lib/jarvis/tools/<name>.ts` exporting a `JarvisTool` (see `weather.ts`).
2. Add it to the `TOOLS` array in `src/lib/jarvis/tools/index.ts`.
3. Update `CAPABILITIES` in `persona.ts`.

## Deploying (Vercel Hobby, free)

1. **Code to GitHub:** create a **private** repository and push the project. `.env*` files are git-ignored, keys never go to GitHub.
2. **Vercel:** sign in at vercel.com with GitHub → *Add New → Project* → import the repository. Framework: Next.js (detected). Don't deploy yet.
3. **Environment variables** (Project → Settings → Environment Variables, for *Production*):

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same as in `.env.local` |
   | `OPENROUTER_API_KEY` | a **new** OpenRouter key (rotate the old one) |
   | `OPENROUTER_MODEL`, `OPENROUTER_IMAGE_MODEL`, `DEFAULT_CITY` | optional, as in `.env.local` |
   | `ICLOUD_USERNAME`, `ICLOUD_APP_PASSWORD`, `ICLOUD_DEFAULT_CALENDAR` | Apple Calendar, as in `.env.local` |
   | `APP_URL` | your Vercel URL, e.g. `https://jarvis-xyz.vercel.app` |
   | `CRON_SECRET` | a long random string (e.g. from a password manager). Vercel sends it to the cron route. |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API → `service_role`. **Secret**, server only, only used by the cron job. |
   | `JARVIS_USER_ID` | optional: your user id (Supabase → Authentication → Users). Without it the cron job uses whoever sent the latest school data. |

4. **Deploy.** Then open the URL, log in, check `/school` and `/connections`.
5. **Supabase:** Authentication → URL Configuration → *Site URL* = your Vercel URL (only matters for e-mails like password reset).

**Daily job:** `vercel.json` runs `/api/cron/daily` once a day at 09:30 UTC (10:30 in Zurich, after the school agents).
It syncs exams and submissions into the "Schule (Jarvis)" calendar, without anyone having Jarvis open. On the Hobby plan
crons run at most once a day and may fire any time within that hour. Logs: Vercel → Project → Logs (filter `/api/cron`).

**Own server instead:** `npm run build` then `npm start` (Node.js 20+), behind Caddy or Nginx with HTTPS. With Nginx keep
response buffering off for `/api/chat` (the route already sends `X-Accel-Buffering: no`). Call `/api/cron/daily`
with `Authorization: Bearer $CRON_SECRET` from your own cron.

## Scripts

- `npm run dev` - development server
- `npm run build` - production build
- `npm start` - run the production build
- `npm run lint` - lint
