import { waitUntil } from "@vercel/functions";
import type { Bindings } from "../worker/core.ts";
import { listener } from "./listener.ts";

const e = process.env;
const env = {
  ...e,
  DATABASE_URL: e.DATABASE_URL ?? e.POSTGRES_URL ?? "",
  APP_URL: e.APP_URL || `https://${e.VERCEL_PROJECT_PRODUCTION_URL ?? e.VERCEL_URL}`,
} as unknown as Bindings;

export default listener(env, true, waitUntil);
