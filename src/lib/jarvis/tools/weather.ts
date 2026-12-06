import { getWeather } from "@/lib/weather";
import type { JarvisTool } from "./types";

export const weatherTool: JarvisTool = {
  name: "get_weather",
  statusText: "Checking the weather",
  description:
    "Get the current weather and today's min/max temperature. " +
    "Leave 'location' empty to use the user's current location (or their default city).",
  parameters: {
    type: "object",
    properties: {
      location: {
        type: "string",
        description: "City name, e.g. 'Zurich' or 'London'. Optional.",
      },
    },
    additionalProperties: false,
  },
  async execute(args, ctx) {
    const location = typeof args.location === "string" ? args.location : undefined;
    return { data: await getWeather({ city: location, coords: ctx.coords }) };
  },
};
