#!/usr/bin/env node
/**
 * Apply SQL migrations in supabase/migrations in lexical order.
 *
 * Usage:
 *   DATABASE_URL=postgres://... npm run db:migrate
 *
 * Requires `psql` on PATH (ships with the Postgres client tools). This keeps the
 * project dependency-free for migrations; for richer workflows use the Supabase
 * CLI (`supabase db push`).
 */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const dir = join(process.cwd(), "supabase", "migrations");
const url = process.env.DATABASE_URL;

if (!url) {
  console.error("DATABASE_URL is not set. Aborting.");
  process.exit(1);
}

const files = readdirSync(dir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

if (files.length === 0) {
  console.log("No migrations found.");
  process.exit(0);
}

for (const file of files) {
  const path = join(dir, file);
  console.log(`Applying ${file}...`);
  const result = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-f", path], {
    stdio: "inherit",
  });

  if (result.status !== 0) {
    console.error(`Migration failed: ${file}`);
    process.exit(result.status ?? 1);
  }
}

console.log("Migrations applied.");
