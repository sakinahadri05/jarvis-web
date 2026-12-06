"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

type Source = "moodle" | "teams";

type SourceStatus = {
  key: { created_at: string; last_used_at: string | null } | null;
  snapshot: {
    data_as_of: string | null;
    received_at: string;
    status: string | null;
    failed: boolean;
    counts: { open: number; overdue: number; done: number };
    exams: { id: string; date: string | null }[];
  } | null;
};

type Status = {
  sources: Record<Source, SourceStatus>;
  endpoints: Record<Source, string>;
  origin: string;
  publicKey: string;
};

const INFO: Record<Source, { title: string; text: string }> = {
  moodle: {
    title: "Lehre · Moodle (via your Claude scheduled task)",
    text: "Your Moodle agent in Claude reads Moodle and GitHub. With a key it also sends its data here.",
  },
  teams: {
    title: "BM · Teams + OneNote (via a Claude scheduled task)",
    text: "A second scheduled task reads your Teams assignments, the OneNote class notebooks and the channel files (exam dates, learning goals) in your Chrome and sends them here. Your school blocks direct Microsoft access, so this is the way.",
  },
};

function fmt(iso: string | null | undefined) {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sendStep(s: Status, source: Source, key: string) {
  const body =
    source === "moodle"
      ? `JSON.stringify({ p_key: "${key}", p_data: DATA })`
      : `JSON.stringify({ p_key: "${key}", p_source: "teams", p_data: DATA })`;
  return `1. Öffne einen neuen Chrome-Tab mit ${s.origin}
   (Es erscheint eine kurze JSON-Meldung. Das ist normal.)
2. Führe in diesem Tab dieses JavaScript aus. Ersetze DATA durch den vollständigen JSON-Block:

await fetch("${s.endpoints[source]}", {
  method: "POST",
  headers: { "apikey": "${s.publicKey}", "Content-Type": "application/json" },
  body: ${body}
}).then(async r => r.status + " " + await r.text());

3. Erwartet ist "200" mit "ok": true. Bei einem Fehler: nicht wiederholen, den Fehler melden, den Durchlauf nicht abbrechen.
4. Schliesse den Tab danach.
5. Der Wert von p_key ist geheim: Schreibe ihn nie in ein Artifact, ein Log, eine Datei oder eine Zusammenfassung.`;
}

/** Paragraph added to the existing Moodle task (German, like the task). */
function moodleInstructions(s: Status, key: string) {
  return `## Zusatz: Daten an Jarvis senden

Am Ende JEDES Durchlaufs (auch wenn er abgebrochen wurde, z. B. Session abgelaufen) schickst du den aktuellen agent-data-Block zusätzlich an Jarvis, genau so, wie du ihn ins Artifact geschrieben hast:

${sendStep(s, "moodle", key)}
   Schreibe ins Log nur das Ergebnis, z. B. "[jarvis] An Jarvis gesendet: 200".`;
}

/** Complete prompt for a NEW scheduled task that reads Teams + OneNote. */
function teamsInstructions(s: Status, key: string) {
  return `# Teams-Agent für Jarvis (BM)

Du bist mein Schul-Agent für die Berufsmaturität (BM). Du liest in meinem Chrome, in dem ich mit meinem Schulkonto bei Microsoft angemeldet bin, meine Aufgaben aus Microsoft Teams, Prüfungsdaten und Lernziele aus den OneNote-Kursnotizbüchern und aus den Dateien der Teams-Kanäle. Alles soll an einem Ort zusammenkommen: Am Schluss schickst du es an meine App Jarvis.

## Regeln
- Du arbeitest nur lesend. Gib nie etwas ab, lade nichts hoch, markiere nichts als erledigt, schreibe keine Nachrichten und reagiere auf nichts.
- In OneNote, Word, Excel und PowerPoint klickst du nie in den Inhalt und tippst nichts, denn Office speichert jede Änderung sofort. Lies den Text mit dem Werkzeug für den Seitentext. Öffnet sich ein Dokument im Bearbeitungsmodus, nur lesen und wieder schliessen.
- Erscheint eine Microsoft-Anmeldeseite oder "Konto auswählen": kein Passwort eingeben und nichts auswählen. Hör mit dem Lesen auf und mach direkt mit Schritt 5 weiter (mit "ok": false).
- Arbeite in einem eigenen neuen Tab und schliesse ihn am Schluss. Lade keine Dateien herunter.
- Erfinde nichts. Ist etwas unklar, schreib es in "hinweis" mit "Unsicher: ...".
- Der Wert von p_key in Schritt 5 ist geheim: Schreib ihn nie in eine Zusammenfassung, ein Log, ein Artifact oder eine Datei.

## Schritt 1: Aufgaben in Teams
1. Öffne https://teams.microsoft.com und links die App "Aufgaben" (englisch "Assignments"). Ist sie nicht sichtbar, suche sie unter "Apps" oder "...".
2. Lies alle BM-Klassen: offene Aufgaben (zugewiesen, bevorstehend, überfällig) und die abgegebenen oder zurückgegebenen der letzten 30 Tage.
3. Öffne jede Aufgabe, die du mitnimmst, und lies Anweisungen, Fälligkeit, Punkte und die Namen der Anhänge.
4. Bestimme für jede Aufgabe die Art ("art"):
   - "abgabe": Ich muss etwas abgeben oder hochladen, in der Aufgabe selbst oder in einen Ordner unter "Dateien" eines Kanals (z. B. Projekt, Präsentation, Brief, Bericht). Schreib in "abgabeort", wohin genau (z. B. "Teams > Allgemein > Dateien > Presentations" oder "in der Aufgabe").
   - "pruefung": Prüfung, Test oder Examen. Nimm sie zusätzlich in "pruefungen" auf (Schritt 4).
   - "hausaufgabe": Nichts abzugeben, z. B. Voci lernen, Übungen im Buch, Lesen. Viele Aufgaben, besonders "HW" in Englisch, sind solche Hausaufgaben: Die Lehrperson erwartet nicht, dass ich auf "Abgeben" klicke.
5. Welche überfälligen Aufgaben du mitnimmst: Hausaufgaben nur, wenn sie höchstens 7 Tage überfällig sind. Abgaben und Prüfungen bis 60 Tage zurück. Ältere lässt du weg.
6. Bei Abgaben in einen Kanal-Ordner: Schau im Ordner nach, ob dort schon eine Datei mit meinem Namen liegt (nur die Liste ansehen, nichts öffnen oder ändern). Wenn ja: "submitted": true und im "hinweis" "Datei im Ordner gefunden: <Dateiname>".
7. Heisst eine Aufgabe nur "HW" oder ähnlich, bilde einen kurzen Titel aus den Anweisungen, z. B. "HW: Vocabulary Unit 5" oder "HW: Präsentation vorbereiten".
8. Ordne jede Aufgabe einem Fach zu (aus dem Klassennamen, z. B. Mathematik, Deutsch, Französisch, Englisch, FRW, Wirtschaft und Recht, Geschichte und Politik). Schreib den Fachnamen immer gleich.

## Schritt 2: Prüfungen und Lernziele im Kursnotizbuch (OneNote in Teams)
1. Öffne das Kursnotizbuch IMMER direkt in Teams, nie separat auf onenote.com (dort fehlen die Inhalte): Geh in Teams links auf "Teams", öffne die BM-Klasse (das Team des Fachs), dann den Kanal "Allgemein" und oben im Kanal den Reiter "Class Notebook" bzw. "Kursnotizbuch". Es öffnet sich direkt in Teams.
2. Schau im Kursnotizbuch die Abschnitte "Inhaltsbibliothek" (Content Library), "Platz für Zusammenarbeit" und meinen eigenen Bereich durch. Lies Seiten, die nach Prüfungen, Lernzielen oder Terminen aussehen (z. B. "Prüfung", "Test", "Examen", "Lernziele", "LZ", "Programm", "Termine", "Semesterplan", "Repetition") und in den letzten 90 Tagen geändert wurden, dazu Semester- oder Jahrespläne.
3. Mach das für jedes BM-Fach. Notiere jede Prüfung, die heute oder später stattfindet oder in den letzten 14 Tagen war: Fach, Datum, Titel, Stoff und Lernziele.

## Schritt 3: Dateien im Tab "Freigegeben" der Teams-Kanäle
1. Öffne in Teams jede BM-Klasse, dort den Kanal "Allgemein" und oben den Reiter "Freigegeben" (heisst manchmal "Dateien" bzw. "Files"). Hat die Klasse weitere Kanäle, schau dort ebenfalls in "Freigegeben".
2. Besonders wichtig bei Wirtschaft und Recht (WR) und Finanz- und Rechnungswesen (FRW): Die Lehrperson legt dort meistens eine Datei zur Semesterplanung ab (Name z. B. "Semesterplanung", "Semesterplan", "Jahresplanung", "Planung", "Programm" oder ähnlich). Such sie, auch in Unterordnern, und lies daraus alle Prüfungsdaten und den Stoff. Prüf das Gleiche bei Geschichte und Politik und den anderen Fächern.
3. Achte auch auf Ordner und Dateien mit "Prüfung", "Test", "Examen", "Lernziele" oder "Termine" im Namen. Schau nur Dateien an, die in den letzten 90 Tagen geändert wurden, plus Semester- oder Jahrespläne.
4. Öffne diese Dateien in der Ansicht in Teams bzw. im Browser (Word, PDF, Excel, PowerPoint) und lies Prüfungsdaten, Stoff und Lernziele heraus. Nichts ändern, nichts herunterladen.
5. Steht dieselbe Prüfung an mehreren Orten (Aufgabe, Kursnotizbuch, Datei), führe sie zu EINER Prüfung zusammen und nenne in "quelle" alle Fundorte.

## Schritt 4: Datenblock bauen
Baue genau dieses JSON. Zeiten im Format ISO 8601 mit Schweizer Zeitzone.

{
  "run": "2026-12-04T17:00:00+01:00",
  "status": "OK",
  "ok": true,
  "fazit": "1 bis 3 Sätze: was neu ist, welche Abgaben und Prüfungen bald kommen, Probleme",
  "aufgaben": [
    {
      "id": "ENG-20261206-Presentation",
      "fach": "Englisch",
      "title": "HW: Presentation and class activity",
      "art": "abgabe",
      "abgabeort": "Teams > Allgemein > Dateien > Presentations",
      "due": "2026-12-06T23:59:00+01:00",
      "status": "Zugewiesen",
      "submitted": false,
      "punkte": null,
      "beschreibung": "Anweisungen gekürzt, höchstens 600 Zeichen",
      "todo": ["konkrete Schritte, falls aus den Anweisungen klar"],
      "aufwand": "klein, mittel oder gross (Schätzung)",
      "hinweis": "z. B. Anhänge: Vorlage.pptx",
      "link": "Link zur Aufgabe in Teams oder null"
    }
  ],
  "pruefungen": [
    {
      "id": "MAT-P-20261215",
      "fach": "Mathematik",
      "title": "Prüfung Quadratische Funktionen",
      "date": "2026-12-15",
      "stoff": "Themen",
      "lernziele": "Lernziele, gekürzt, höchstens 800 Zeichen",
      "info": "Hilfsmittel, Dauer, Raum",
      "quelle": "OneNote Mathematik > Prüfungen > Prüfung 3; Teams Dateien > Semesterplan.docx"
    }
  ]
}

- "art" ist "abgabe", "pruefung" oder "hausaufgabe". "abgabeort" nur bei Abgaben, sonst null.
- "status" einer Aufgabe ist einer dieser Werte: Zugewiesen, Überfällig, Abgegeben, Zurückgegeben. "submitted" ist true bei Abgegeben und Zurückgegeben (und wenn die Datei im Abgabe-Ordner liegt).
- "due" und "date" sind null, wenn kein Datum bekannt ist. "punkte" ist z. B. "8/10" oder null.
- Die ids müssen bei jedem Durchlauf gleich bleiben. Aufbau: Fachkürzel, dann Datum (JJJJMMTT, bei Aufgaben ohne Datum "offen"), dann 1 bis 3 Wörter ohne Leerzeichen und ohne Umlaute. Prüfungen bekommen "-P-" vor dem Datum. Fachkürzel: MAT, DEU, FRA, ENG, FRW, WR, GP, NW, für andere Fächer die ersten 3 Buchstaben.
- Wurde der Durchlauf abgebrochen: "status": "Abgebrochen: <Grund>", "ok": false, "aufgaben": [] und "pruefungen": []. Jarvis behält dann den letzten guten Stand.

## Schritt 5: An Jarvis senden
${sendStep(s, "teams", key)}

## Schritt 6: Kurz melden
Schreib mir am Schluss auf Deutsch in 3 bis 8 Zeilen: die nächsten Abgaben (mit Abgabeort), kommende Prüfungen, wo du Prüfungsdaten gefunden hast und wo nicht, Probleme und das Ergebnis von Schritt 5 (nur Statuscode und "ok").`;
}

export function Connections() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/connections", { cache: "no-store" });
    if (!res.ok) throw new Error("Could not load the connection status.");
    return (await res.json()) as Status;
  }, []);

  useEffect(() => {
    let cancelled = false;
    load()
      .then((s) => !cancelled && setStatus(s))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : "Error"));
    return () => {
      cancelled = true;
    };
  }, [load]);

  const reload = useCallback(async () => setStatus(await load()), [load]);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-3 sm:p-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="glow-text text-xl font-semibold tracking-[0.3em] text-accent">
            JARVIS
          </Link>
          <span className="hud-label">Connections</span>
        </div>
        <Link
          href="/"
          className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-muted transition-colors hover:border-accent/40 hover:text-foreground"
        >
          ← Back to chat
        </Link>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}

      {(["moodle", "teams"] as const).map((source) => (
        <SourceCard key={source} source={source} status={status} onChanged={reload} onError={setError} />
      ))}

      <CalendarCard />

      <p className="text-center text-xs text-muted">
        The keys can only <em>send</em> data to Jarvis, never read anything. See everything on the{" "}
        <Link href="/school" className="text-accent hover:underline">
          School page
        </Link>
        .
      </p>
    </div>
  );
}

function SourceCard({
  source,
  status,
  onChanged,
  onError,
}: {
  source: Source;
  status: Status | null;
  onChanged: () => Promise<void>;
  onError: (msg: string | null) => void;
}) {
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const s = status?.sources[source];
  const snap = s?.snapshot;

  async function createKey() {
    if (s?.key && !window.confirm("Create a new key? The old one stops working immediately, so you must update the scheduled task.")) return;
    setBusy(true);
    onError(null);
    try {
      const res = await fetch("/api/connections/key", { method: "POST", body: JSON.stringify({ source }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not create the key.");
      setNewKey(data.key as string);
      await onChanged();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not create the key.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeKey() {
    if (!window.confirm("Revoke the key? This scheduled task can no longer send data to Jarvis. Data already received stays.")) return;
    setBusy(true);
    onError(null);
    try {
      const res = await fetch("/api/connections/key", { method: "DELETE", body: JSON.stringify({ source }) });
      if (!res.ok) throw new Error("Could not revoke the key.");
      setNewKey(null);
      await onChanged();
    } catch (e) {
      onError(e instanceof Error ? e.message : "Could not revoke the key.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const text = newKey && status ? (source === "moodle" ? moodleInstructions : teamsInstructions)(status, newKey) : null;

  return (
    <>
      <section className="hud-panel p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-medium">{INFO[source].title}</h2>
            <p className="mt-1 text-sm text-muted">{INFO[source].text}</p>
          </div>
          <span
            className={`mt-1 shrink-0 rounded-full border px-2.5 py-0.5 text-xs ${
              !s
                ? "border-white/10 text-muted"
                : snap
                  ? snap.failed
                    ? "border-orange-400/40 text-orange-300"
                    : "border-emerald-400/40 text-emerald-300"
                  : s.key
                    ? "border-accent/40 text-accent"
                    : "border-white/10 text-muted"
            }`}
          >
            {!s ? "Loading" : snap ? (snap.failed ? "Last run failed" : "Receiving") : s.key ? "Waiting for data" : "Not connected"}
          </span>
        </div>

        {s && (
          <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            <Item label="Data as of" value={fmt(snap?.data_as_of)} />
            <Item label="Received by Jarvis" value={fmt(snap?.received_at)} />
            <Item label="Last run" value={snap?.status ?? "–"} warn={snap?.failed} />
            <Item
              label="Tasks"
              value={snap ? `${snap.counts.open} open · ${snap.counts.overdue} overdue · ${snap.counts.done} done` : "–"}
            />
            <Item
              label="Key"
              value={s.key ? `created ${fmt(s.key.created_at)} · last used ${fmt(s.key.last_used_at)}` : "none"}
            />
            <Item
              label="Exams"
              value={snap?.exams.length ? snap.exams.map((e) => `${e.id} (${e.date ?? "?"})`).join(", ") : "–"}
            />
          </dl>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            onClick={createKey}
            disabled={busy || !s}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-black transition-[opacity,transform] hover:opacity-90 active:scale-[0.97] disabled:opacity-40"
          >
            {s?.key ? "Create new key" : source === "teams" ? "Create key and agent prompt" : "Create key"}
          </button>
          {s?.key && (
            <button
              onClick={revokeKey}
              disabled={busy}
              className="rounded-lg border border-white/10 px-4 py-2 text-sm text-muted transition-colors hover:border-red-400/40 hover:text-red-300 disabled:opacity-40"
            >
              Revoke key
            </button>
          )}
        </div>
      </section>

      {text && (
        <section className="hud-panel border-accent/40 p-4 sm:p-5">
          <h2 className="font-medium text-accent">
            {source === "moodle" ? "Add this to your Moodle task" : "Create a new scheduled task with this prompt"}
          </h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted">
            <li>Copy the text below. It contains your secret key, and it is shown only now.</li>
            {source === "moodle" ? (
              <li>In Claude, open your scheduled Moodle task, edit its instructions and paste it at the end.</li>
            ) : (
              <li>
                In Claude, create a new scheduled task (e.g. &quot;Teams-Agent&quot;, daily in the afternoon) that can use
                Chrome, and paste this as its instructions. Stay signed in to Teams in Chrome.
              </li>
            )}
            <li>Run the task once. This card should then show &quot;Receiving&quot;.</li>
          </ol>
          <div className="mt-3 overflow-hidden rounded-lg border border-white/10 bg-black/40">
            <div className="flex items-center justify-between border-b border-white/5 px-3 py-1.5">
              <span className="font-mono text-xs text-muted">instructions for the task</span>
              <button
                onClick={() => copy(text)}
                className="rounded px-2 py-0.5 text-xs text-muted hover:bg-white/5 hover:text-accent"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
            <pre className="max-h-80 overflow-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-foreground/90">
              {text}
            </pre>
          </div>
          <p className="mt-2 text-xs text-muted">
            Don&apos;t paste this into a chat. If it leaks, click &quot;Create new key&quot;: the old key stops working.
          </p>
        </section>
      )}
    </>
  );
}

function Item({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <dt className="hud-label">{label}</dt>
      <dd className={warn ? "text-orange-300" : ""}>{value}</dd>
    </div>
  );
}

/** Apple Calendar status + setup steps. The password lives only in .env.local, never in the browser. */
function CalendarCard() {
  const [state, setState] = useState<{ configured: boolean; count?: number; error?: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    fetch(`/api/calendar?days=7&tz=${encodeURIComponent(tz)}`)
      .then((r) => r.json())
      .then((d) => !cancelled && setState({ configured: d.configured, count: d.events?.length, error: d.error }))
      .catch(() => !cancelled && setState({ configured: true, error: "Could not check the calendar." }));
    return () => {
      cancelled = true;
    };
  }, []);

  const ok = state?.configured && !state.error;
  return (
    <section className="hud-panel p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Apple Calendar</h2>
          <p className="text-sm text-muted">iCloud calendars via CalDAV. Jarvis can read events and add new ones.</p>
        </div>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs ${
            !state
              ? "border-white/10 text-muted"
              : ok
                ? "border-emerald-400/30 text-emerald-300"
                : state.configured
                  ? "border-red-400/30 text-red-300"
                  : "border-white/10 text-muted"
          }`}
        >
          {!state ? "Checking…" : ok ? "Connected" : state.configured ? "Error" : "Not connected"}
        </span>
      </div>
      {ok && <p className="mt-3 text-sm">{state.count ?? 0} events in the next 7 days.</p>}
      {state?.error && <p className="mt-3 text-sm text-red-300">{state.error}</p>}
      {state && !ok && (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>
            Open <span className="text-foreground">appleid.apple.com</span> → Sign-In and Security → App-Specific
            Passwords and create one named &quot;Jarvis&quot;. Never use your normal Apple ID password.
          </li>
          <li>
            Add to <code className="text-foreground">.env.local</code>:{" "}
            <code className="text-foreground">ICLOUD_USERNAME</code> (your Apple ID e-mail) and{" "}
            <code className="text-foreground">ICLOUD_APP_PASSWORD</code>. Optional:{" "}
            <code className="text-foreground">ICLOUD_DEFAULT_CALENDAR</code> (name of the calendar for new events).
          </li>
          <li>Restart Jarvis (stop and start <code className="text-foreground">npm run dev</code>).</li>
        </ol>
      )}
    </section>
  );
}
