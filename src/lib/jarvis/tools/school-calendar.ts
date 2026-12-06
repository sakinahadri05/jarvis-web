import { calendarConfigured } from "@/lib/jarvis/calendar";
import { syncSchoolCalendar } from "@/lib/jarvis/school-calendar";
import type { JarvisTool } from "./types";

export const syncSchoolCalendarTool: JarvisTool = {
  name: "sync_school_calendar",
  statusText: "Updating your school calendar",
  description:
    "Copy all upcoming school exams and open submissions (Moodle + Teams) into the user's Apple Calendar, " +
    "in a separate calendar 'Schule (Jarvis)' with reminders. Safe to run any time: it updates changed entries " +
    "and removes done ones. Use it when the user wants their exams/deadlines in the calendar.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  async execute(_args, ctx) {
    if (!calendarConfigured()) return { data: { error: "Apple Calendar is not connected." } };
    return { data: await syncSchoolCalendar(ctx.supabase) };
  },
};
