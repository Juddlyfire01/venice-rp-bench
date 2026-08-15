import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Load KEY=VALUE pairs from .env into process.env if unset. Does not print values. */
export function loadEnv(dir = process.cwd()): void {
  const path = resolve(dir, ".env");
  if (!existsSync(path)) {
    return;
  }
  const text = readFileSync(path, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq < 1) {
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

export function requireApiKey(): string {
  const key = process.env.VENICE_API_KEY?.trim();
  if (!key) {
    throw new Error("VENICE_API_KEY is not set. Copy .env.example to .env.");
  }
  return key;
}
