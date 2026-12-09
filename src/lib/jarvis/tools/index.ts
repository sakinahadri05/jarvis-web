import "server-only";
import type { JarvisTool, ToolContext } from "./types";
import { weatherTool } from "./weather";
import { imageTool } from "./image";
import { forgetTool, rememberTool, updateMemoryTool } from "./memory";
import { schoolTool } from "./school";
import { calendarEventsTool, createCalendarEventTool } from "./calendar";
import { syncSchoolCalendarTool } from "./school-calendar";
import { briefingTool } from "./briefing";

// Register new tools here (calendar, reminders, email, ...).
const TOOLS: JarvisTool[] = [weatherTool, imageTool, rememberTool, updateMemoryTool, forgetTool, schoolTool,
  calendarEventsTool, createCalendarEventTool, syncSchoolCalendarTool, briefingTool];

const byName = new Map(TOOLS.map((t) => [t.name, t]));

/** Tool definitions in the format OpenRouter expects. */
export function toolDefinitions() {
  return TOOLS.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));
}

export function getTool(name: string): JarvisTool | undefined {
  return byName.get(name);
}

/**
 * Runs a tool. `output` is the JSON string for the model (errors included);
 * `display` is optional Markdown to show the user directly.
 */
export async function runTool(
  name: string,
  rawArgs: string,
  ctx: ToolContext,
): Promise<{ output: string; display?: string }> {
  const tool = byName.get(name);
  if (!tool) return { output: JSON.stringify({ error: `Unknown tool: ${name}` }) };
  let args: Record<string, unknown> = {};
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return { output: JSON.stringify({ error: "Invalid tool arguments" }) };
  }
  try {
    const result = await tool.execute(args, ctx);
    return { output: JSON.stringify(result.data), display: result.display };
  } catch (err) {
    console.error(`[tool:${name}]`, err);
    return { output: JSON.stringify({ error: err instanceof Error ? err.message : "Tool failed" }) };
  }
}

export type { ToolContext };
