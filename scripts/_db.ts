import { connect } from "../src/worker/core.ts";
import { existsSync, readFileSync } from "node:fs";

// Scripts read DATABASE_URL from the environment, or from .dev.vars on your own computer.
function fromDevVars() {
  if (!existsSync(".dev.vars")) return undefined;
  return readFileSync(".dev.vars", "utf8").match(/^DATABASE_URL="?([^"\n]+)"?/m)?.[1];
}
const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || process.env.POSTGRES_URL || fromDevVars();
if (!url) {
  console.error("Set DATABASE_URL first (see README, step 2).");
  process.exit(1);
}
export const sql = connect(url);
