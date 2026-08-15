import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { BenchConfig } from "./types.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const ROOT = root;

export function loadConfig(): BenchConfig {
  const raw = JSON.parse(readFileSync(resolve(root, "config/default.json"), "utf8")) as BenchConfig;
  return raw;
}

export function repoPath(...parts: string[]): string {
  return resolve(root, ...parts);
}
