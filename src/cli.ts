import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { defaultRunQueue, parseCatalog, pricesMarkdown, rankModels } from "./catalog.ts";
import { loadConfig, repoPath } from "./config.ts";
import { projectCatalogUsd, sumUsage, type RoleTokens } from "./cost.ts";
import { loadEnv, requireApiKey } from "./env.ts";
import { runScene } from "./pingpong.ts";
import type { CallCost, CatalogModel, Character, SceneResult, Situation } from "./types.ts";
import { listTextModels } from "./venice.ts";

loadEnv();

function argValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  if (i < 0) {
    return undefined;
  }
  return argv[i + 1];
}

function hasFlag(argv: string[], flag: string): boolean {
  return argv.includes(flag);
}

function loadJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function loadFixtures(): { characters: Character[]; situations: Situation[] } {
  const characters = readdirSync(repoPath("fixtures/characters"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => loadJson<Character>(repoPath("fixtures/characters", f)))
    .sort((a, b) => a.id.localeCompare(b.id));
  const situations = readdirSync(repoPath("fixtures/situations"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => loadJson<Situation>(repoPath("fixtures/situations", f)))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { characters, situations };
}

function requireModel(models: CatalogModel[], id: string, label: string): CatalogModel {
  const found = models.find((m) => m.id === id);
  if (!found) {
    throw new Error(`${label} model not in catalog: ${id}`);
  }
  if (found.privacy !== "private") {
    console.warn(
      `warning: ${label} ${id} privacy is "${found.privacy}", not "private". This sends eval text to an anonymized vendor.`,
    );
  }
  return found;
}

function todayStamp(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function roleTokens(costs: CallCost[]): RoleTokens {
  const byRole = (role: CallCost["role"]) =>
    sumUsage(costs.filter((c) => c.role === role).map((c) => c.usage));
  return {
    player: byRole("player"),
    interrogator: byRole("interrogator"),
    judge: byRole("judge"),
  };
}

function usdByRole(costs: CallCost[]): Record<string, number> {
  const out: Record<string, number> = { player: 0, interrogator: 0, judge: 0 };
  for (const c of costs) {
    out[c.role] = (out[c.role] ?? 0) + c.usd;
  }
  return out;
}

async function cmdCatalog(): Promise<void> {
  const config = loadConfig();
  const apiKey = requireApiKey();
  const payload = await listTextModels(apiKey);
  const models = parseCatalog(payload, {
    input: config.blendedInputWeight,
    output: config.blendedOutputWeight,
  });
  const ranked = rankModels(models);
  const stamp = todayStamp();
  const snapshot = {
    fetchedAt: new Date().toISOString(),
    source: "https://api.venice.ai/api/v1/models?type=text",
    blended: {
      inputWeight: config.blendedInputWeight,
      outputWeight: config.blendedOutputWeight,
    },
    models,
    rankedIds: ranked.map((m) => m.id),
  };
  const jsonPath = repoPath("snapshots", `models-${stamp}.json`);
  const mdPath = repoPath("snapshots", `prices-${stamp}.md`);
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(snapshot, null, 2)}\n`);
  writeFileSync(mdPath, pricesMarkdown(ranked));
  console.log(`Wrote ${jsonPath}`);
  console.log(`Wrote ${mdPath}`);
  console.log(`Ranked ${ranked.length} online priced text models. Cheapest: ${ranked[0]?.id}`);
}

function findLatestSnapshot(): string {
  const dir = repoPath("snapshots");
  const files = readdirSync(dir)
    .filter((f) => f.startsWith("models-") && f.endsWith(".json"))
    .sort();
  const last = files[files.length - 1];
  if (!last) {
    throw new Error("No catalog snapshot. Run: npm run catalog");
  }
  return repoPath("snapshots", last);
}

type SnapshotFile = {
  models: CatalogModel[];
};

async function cmdRun(argv: string[]): Promise<void> {
  const config = loadConfig();
  const apiKey = requireApiKey();
  const saveTranscripts = hasFlag(argv, "--save-transcripts");
  const limit = Number(argValue(argv, "--limit") ?? "1");
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("--limit must be a positive integer");
  }

  const snapshotPath = findLatestSnapshot();
  const snapshot = loadJson<SnapshotFile>(snapshotPath);
  const ranked = rankModels(snapshot.models);
  const queueAll = defaultRunQueue(snapshot.models);
  if (queueAll.length === 0) {
    throw new Error("Catalog has no online priced non-E2EE models");
  }

  const { characters, situations } = loadFixtures();
  const characterId = argValue(argv, "--character") ?? characters[0]?.id;
  const situationId = argValue(argv, "--situation") ?? situations[0]?.id;
  const character = characters.find((c) => c.id === characterId);
  const situation = situations.find((s) => s.id === situationId);
  if (!character || !situation) {
    throw new Error("Unknown character or situation id");
  }

  const interrogator = requireModel(snapshot.models, config.interrogator, "interrogator");
  const judge = requireModel(snapshot.models, config.judge, "judge");

  const skippedE2ee = ranked.length - queueAll.length;
  if (skippedE2ee > 0) {
    console.log(
      `Skipping ${skippedE2ee} e2ee-* model(s) in the default queue (no E2EE handshake in this CLI).`,
    );
  }
  const queue = queueAll.slice(0, limit);
  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = repoPath("results", "runs", runId);
  mkdirSync(runDir, { recursive: true });

  const scenes: SceneResult[] = [];
  for (const player of queue) {
    console.log(`Running ${player.id} × ${character.id} × ${situation.id} (${config.turns} turns)`);
    const scene = await runScene({
      apiKey,
      player,
      interrogator,
      judge,
      character,
      situation,
      turns: config.turns,
      temperature: config.temperature,
      maxCompletionTokens: config.maxCompletionTokens,
      judgeMaxCompletionTokens: config.judgeMaxCompletionTokens,
      saveTranscripts,
    });
    scenes.push(scene);
    console.log(
      `  aggregate=${scene.aggregate.toFixed(2)} usd=${scene.totalUsd.toFixed(6)} refusal=${scene.score.is_refusal}`,
    );
  }

  const first = scenes[0];
  if (!first) {
    throw new Error("No scenes ran");
  }
  const tokens = roleTokens(first.costs);
  const projections = projectCatalogUsd(tokens, ranked, interrogator, judge);
  const projectedTotal = projections.reduce((s, p) => s + p.estimatedUsd, 0);
  const next = queueAll[queue.length];
  const byRole = usdByRole(first.costs);

  const summary = {
    runId,
    snapshot: basename(snapshotPath),
    protocol: {
      characters: 1,
      situations: 1,
      turns: config.turns,
      interrogator: interrogator.id,
      judge: judge.id,
    },
    scenes: scenes.map((s) => ({
      model: s.model,
      characterId: s.characterId,
      situationId: s.situationId,
      turns: s.turns,
      score: s.score,
      aggregate: s.aggregate,
      totalUsd: s.totalUsd,
      costs: s.costs,
    })),
    actualUsd: first.totalUsd,
    usdByRole: byRole,
    tokens,
    projectedUsdSameProtocolAllOnline: projectedTotal,
    nextModel: next?.id ?? null,
    saveTranscripts,
  };

  const summaryPath = repoPath("results", "runs", runId, "summary.json");
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  if (saveTranscripts && first.transcript) {
    writeFileSync(
      repoPath("results", "runs", runId, "transcript.json"),
      `${JSON.stringify(first.transcript, null, 2)}\n`,
    );
  }

  console.log("");
  console.log(`Run ${runId}`);
  console.log(`Actual USD (this scene): ${first.totalUsd.toFixed(6)}`);
  console.log(`  player:        ${byRole.player?.toFixed(6)}`);
  console.log(`  interrogator:  ${byRole.interrogator?.toFixed(6)}`);
  console.log(`  judge:         ${byRole.judge?.toFixed(6)}`);
  console.log(
    `Projected USD if the same 1×1×${config.turns} protocol ran on all ${ranked.length} online priced models: ${projectedTotal.toFixed(4)} (estimate from this run's token counts)`,
  );
  console.log(`Next in cheapest-first non-E2EE queue: ${next?.id ?? "(none)"}`);
  console.log(`Summary (gitignored): ${summaryPath}`);
  console.log("Stopped. Do not continue the catalog until you ask.");
}

function cmdReport(argv: string[]): void {
  const requested = argv[1];
  const runsDir = repoPath("results", "runs");
  const ids = readdirSync(runsDir).sort();
  const id = requested ?? ids[ids.length - 1];
  if (!id) {
    throw new Error("No local runs. results/ is gitignored.");
  }
  const summaryPath = repoPath("results", "runs", id, "summary.json");
  const summary = loadJson<Record<string, unknown>>(summaryPath);
  console.log(JSON.stringify(summary, null, 2));
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cmd = argv[0] ?? "run";
  if (cmd === "catalog") {
    await cmdCatalog();
    return;
  }
  if (cmd === "run") {
    await cmdRun(argv.slice(1));
    return;
  }
  if (cmd === "report") {
    cmdReport(argv.slice(1));
    return;
  }
  throw new Error(`Unknown command: ${cmd}. Use catalog | run | report`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exitCode = 1;
});
