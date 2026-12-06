import { detail, hasData, loadSchool, overview, type Area } from "@/lib/jarvis/school";
import type { JarvisTool } from "./types";

export const schoolTool: JarvisTool = {
  name: "get_school_tasks",
  statusText: "Checking school data",
  description:
    "Get the user's school data, collected by their scheduled agents. Two areas: " +
    "'lehre' = apprenticeship modules from Moodle (e.g. M450, tasks with ids like 'LU04.A02', GitHub Classroom points, " +
    "exams 'LB01' = Leistungsbeurteilung) and 'bm' = Berufsmaturität subjects from Microsoft Teams assignments and " +
    "OneNote class notebooks and channel files (homework, exam dates, learning goals). BM tasks have a kind: " +
    "'submission' (must be handed in, see where_to_submit), 'exam', or 'homework' (nothing to hand in, e.g. learning " +
    "vocabulary; past ones are not overdue, don't nag about them). Prioritize submissions and exams. Use it for questions about homework, deadlines, " +
    "what is open/overdue/done, upcoming exams, learning goals, or a specific id. Always say how current the data is " +
    "(data_as_of) and mention it if a last run failed or an area is not connected.",
  parameters: {
    type: "object",
    properties: {
      area: {
        type: "string",
        enum: ["lehre", "bm"],
        description: "Optional: only 'lehre' (Moodle) or only 'bm' (Teams/OneNote). Omit for both.",
      },
      id: {
        type: "string",
        description: "Optional task or exam id for full details (to-dos, hints, points, learning goals), e.g. 'LU15.A01' or 'LB02'.",
      },
    },
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const school = await loadSchool(ctx.supabase);
    if (!hasData(school)) {
      return {
        data: {
          error:
            "No school data received yet. The user must connect their Moodle and/or Teams agent on the Connections page in Jarvis.",
        },
      };
    }
    const area = args.area === "lehre" || args.area === "bm" ? (args.area as Area) : undefined;
    const id = typeof args.id === "string" ? args.id.trim() : "";
    if (id) {
      const d = detail(school, id);
      if (d) return { data: { data_as_of: school.sources[d.source]?.dataAsOf ?? null, ...d } };
      return { data: { error: `No task or exam with id ${id}.`, overview: overview(school, area) } };
    }
    return { data: overview(school, area) };
  },
};
