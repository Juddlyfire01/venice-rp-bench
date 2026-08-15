import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { formatPercent, toReportSummary, writeRunArtifacts } from "./artifacts.ts";
import { defaultRunQueue, parseCatalog, pricesMarkdown, rankModels } from "./catalog.ts";
import { loadConfig, repoPath } from "./config.ts";
import { projectCatalogUsd, sumUsage, type RoleTokens } from "./cost.ts";
import { loadEnv, requireApiKey } from "./env.ts";
import { SCORE_MAX } from "./judge.ts";
import { runScene } from "./pingpong.ts";
import type { CallCost, CatalogModel, Character, SceneResult, Situation } from "./types.ts";
import { listTextModels, VeniceError } from "./venice.ts";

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

type SceneRow = {
  model: string;
  characterId: string;
  situationId: string;
  turns: number;
  score: SceneResult["score"];
  aggregate: number;
  totalUsd: number;
  costs: CallCost[];
};

type FailureRow = {
  model: string;
  characterId: string;
  situationId: string;
  error: string;
};

type LeaderboardRow = {
  model: string;
  aggregate: number;
  in_character: number;
  fluency: number;
  entertaining: number;
  is_refusal: boolean;
  usd: number;
  explanation?: string;
};

type SummaryFile = {
  runId?: string;
  snapshot?: string;
  protocol?: {
    turns: number;
    interrogator: string;
    judge: string;
    character: string;
    situation: string;
  };
  scenes?: SceneRow[];
  prior?: SceneRow[];
  failures?: FailureRow[];
  leaderboard?: LeaderboardRow[];
  completed?: number;
  failed?: number;
  scoreMax?: number;
};

function leaderboardFromRows(rows: SceneRow[]): LeaderboardRow[] {
  return [...rows]
    .sort((a, b) => b.aggregate - a.aggregate || a.totalUsd - b.totalUsd)
    .map((s) => ({
      model: s.model,
      aggregate: s.aggregate,
      in_character: s.score.in_character,
      fluency: s.score.fluency,
      entertaining: s.score.entertaining,
      is_refusal: s.score.is_refusal,
      usd: s.totalUsd,
      explanation: s.score.explanation,
    }));
}

function attachExplanations(board: LeaderboardRow[], scenes: SceneRow[]): LeaderboardRow[] {
  const notes = new Map(scenes.map((s) => [s.model, s.score.explanation ?? ""]));
  return board.map((row) => ({
    ...row,
    explanation: row.explanation || notes.get(row.model) || "",
  }));
}

async function emitRunArtifacts(
  dir: string,
  summary: {
    runId: string;
    snapshot: string;
    protocol: {
      turns: number;
      interrogator: string;
      judge: string;
      character: string;
      situation: string;
    };
    leaderboard: LeaderboardRow[];
    failures: FailureRow[];
    completed: number;
    failed: number;
    scoreMax?: number;
  },
  models: CatalogModel[],
): Promise<void> {
  const arts = await writeRunArtifacts(
    dir,
    toReportSummary({
      runId: summary.runId,
      snapshot: summary.snapshot,
      protocol: summary.protocol,
      leaderboard: summary.leaderboard,
      failures: summary.failures.map((f) => ({ model: f.model, error: f.error })),
      completed: summary.completed,
      failed: summary.failed,
      ...(typeof summary.scoreMax === "number" ? { scoreMax: summary.scoreMax } : {}),
    }),
    models,
  );
  console.log(`Leaderboard: ${arts.leaderboard}`);
  console.log(`Overview:    ${arts.overview}`);
  if (arts.pdf) {
    console.log(`PDF:         ${arts.pdf}`);
  } else {
    console.log(`PDF skipped. ${arts.pdfReason ?? "Open overview.html and print to PDF."}`);
  }
}

function sceneRow(s: SceneResult): SceneRow {
  return {
    model: s.model,
    characterId: s.characterId,
    situationId: s.situationId,
    turns: s.turns,
    score: s.score,
    aggregate: s.aggregate,
    totalUsd: s.totalUsd,
    costs: s.costs,
  };
}

function errorText(err: unknown): string {
  if (err instanceof VeniceError) {
    return err.message.slice(0, 300);
  }
  if (err instanceof Error) {
    return err.message.slice(0, 300);
  }
  return String(err).slice(0, 300);
}

function priorRows(characterId: string, situationId: string): SceneRow[] {
  const runsDir = repoPath("results", "runs");
  if (!existsSync(runsDir)) {
    return [];
  }
  const byModel = new Map<string, SceneRow>();
  for (const id of readdirSync(runsDir).sort()) {
    const path = join(runsDir, id, "summary.json");
    if (!existsSync(path)) {
      continue;
    }
    const summary = loadJson<SummaryFile>(path);
    if ((summary.scoreMax ?? 10) !== SCORE_MAX) {
      continue;
    }
    for (const row of summary.scenes ?? []) {
      if (row.characterId === characterId && row.situationId === situationId) {
        byModel.set(row.model, row);
      }
    }
  }
  return [...byModel.values()];
}

function parseQueueLimit(argv: string[], queueLength: number): number {
  if (hasFlag(argv, "--all")) {
    return queueLength;
  }
  const raw = argValue(argv, "--limit") ?? "1";
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) {
    throw new Error("--limit must be a positive integer (or pass --all)");
  }
  return limit;
}

async function cmdRun(argv: string[]): Promise<void> {
  const config = loadConfig();
  const apiKey = requireApiKey();
  const saveTranscripts = hasFlag(argv, "--save-transcripts");
  const rerun = hasFlag(argv, "--rerun");
  const runAll = hasFlag(argv, "--all");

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

  const prior = rerun ? [] : priorRows(character.id, situation.id);
  const done = new Set(prior.map((s) => s.model));
  const remaining = queueAll.filter((m) => !done.has(m.id));
  const limit = parseQueueLimit(argv, remaining.length);
  const queue = remaining.slice(0, limit);

  if (done.size > 0) {
    console.log(
      `Resuming: ${done.size} model(s) already scored for ${character.id} × ${situation.id}.`,
    );
  }
  console.log(`Queue: ${queue.length} of ${queueAll.length} non-E2EE models.`);

  const runId = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = repoPath("results", "runs", runId);
  mkdirSync(runDir, { recursive: true });
  const summaryPath = join(runDir, "summary.json");

  const scenes: SceneResult[] = [];
  const failures: FailureRow[] = [];

  const writeCheckpoint = (): void => {
    const allCosts = scenes.flatMap((s) => s.costs);
    const summary = {
      runId,
      snapshot: basename(snapshotPath),
      protocol: {
        characters: 1,
        situations: 1,
        turns: config.turns,
        interrogator: interrogator.id,
        judge: judge.id,
        character: character.id,
        situation: situation.id,
      },
      scenes: scenes.map(sceneRow),
      prior,
      failures,
      actualUsd: scenes.reduce((sum, row) => sum + row.totalUsd, 0),
      usdByRole: usdByRole(allCosts),
      completed: prior.length + scenes.length,
      failed: failures.length,
      remaining: Math.max(0, queue.length - scenes.length - failures.length),
      saveTranscripts,
      scoreMax: SCORE_MAX,
    };
    writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  };

  for (let i = 0; i < queue.length; i++) {
    const player = queue[i];
    if (!player) {
      continue;
    }
    console.log(
      `[${i + 1}/${queue.length}] ${player.id} × ${character.id} × ${situation.id} (${config.turns} turns)`,
    );
    try {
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
        `  aggregate=${formatPercent(scene.aggregate)} usd=${scene.totalUsd.toFixed(6)} refusal=${scene.score.is_refusal}`,
      );
    } catch (err) {
      const error = errorText(err);
      failures.push({
        model: player.id,
        characterId: character.id,
        situationId: situation.id,
        error,
      });
      console.log(`  FAILED ${error}`);
    }
    writeCheckpoint();
  }

  const successful = [...prior, ...scenes.map(sceneRow)];
  const actualUsd = scenes.reduce((sum, row) => sum + row.totalUsd, 0);
  const allCosts = scenes.flatMap((s) => s.costs);
  const sampleCosts = allCosts.length > 0 ? allCosts : (prior[0]?.costs ?? []);
  const tokens = roleTokens(sampleCosts);
  const projections = projectCatalogUsd(tokens, ranked, interrogator, judge);
  const projectedTotal = projections.reduce((s, p) => s + p.estimatedUsd, 0);
  const byRole = usdByRole(allCosts);
  const leaderboard = [...successful].sort(
    (a, b) => b.aggregate - a.aggregate || a.totalUsd - b.totalUsd,
  );

  const summary = {
    runId,
    snapshot: basename(snapshotPath),
    protocol: {
      characters: 1,
      situations: 1,
      turns: config.turns,
      interrogator: interrogator.id,
      judge: judge.id,
      character: character.id,
      situation: situation.id,
    },
    scenes: scenes.map(sceneRow),
    prior,
    failures,
    leaderboard: leaderboard.map((s) => ({
      model: s.model,
      aggregate: s.aggregate,
      in_character: s.score.in_character,
      fluency: s.score.fluency,
      entertaining: s.score.entertaining,
      is_refusal: s.score.is_refusal,
      usd: s.totalUsd,
      explanation: s.score.explanation,
    })),
    actualUsd,
    usdByRole: byRole,
    tokens,
    projectedUsdSameProtocolAllOnline: projectedTotal,
    completed: successful.length,
    failed: failures.length,
    remaining: 0,
    saveTranscripts,
    scoreMax: SCORE_MAX,
  };
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);

  console.log("");
  console.log(`Run ${runId}`);
  console.log(
    `Completed: ${successful.length}  failed: ${failures.length}  new this run: ${scenes.length}`,
  );
  console.log(`Actual USD (this run): ${actualUsd.toFixed(6)}`);
  if (allCosts.length > 0) {
    console.log(`  player:        ${byRole.player?.toFixed(6)}`);
    console.log(`  interrogator:  ${byRole.interrogator?.toFixed(6)}`);
    console.log(`  judge:         ${byRole.judge?.toFixed(6)}`);
  }
  console.log(
    `Projected USD if the same 1×1×${config.turns} protocol ran on all ${ranked.length} online priced models: ${projectedTotal.toFixed(4)} (estimate from this run's token counts)`,
  );
  console.log("Leaderboard (aggregate desc):");
  for (const row of leaderboard) {
    console.log(`  ${formatPercent(row.aggregate)}  ${row.model}  $${row.totalUsd.toFixed(4)}`);
  }
  if (failures.length > 0) {
    console.log("Failures:");
    for (const f of failures) {
      console.log(`  ${f.model}: ${f.error}`);
    }
  }
  console.log(`Summary (gitignored): ${summaryPath}`);
  await emitRunArtifacts(runDir, summary, snapshot.models);
  if (!runAll && remaining.length > queue.length) {
    console.log(
      `Next in cheapest-first non-E2EE queue: ${remaining[queue.length]?.id ?? "(none)"}`,
    );
  }
}

async function cmdReport(argv: string[]): Promise<void> {
  const requested = argv[0];
  const runsDir = repoPath("results", "runs");
  const ids = existsSync(runsDir) ? readdirSync(runsDir).sort() : [];
  const id = requested ?? ids[ids.length - 1];
  if (!id) {
    throw new Error("No local runs. results/ is gitignored.");
  }
  const runDir = repoPath("results", "runs", id);
  const summaryPath = join(runDir, "summary.json");
  const summary = loadJson<SummaryFile>(summaryPath);
  if (!summary.runId || !summary.snapshot || !summary.protocol) {
    throw new Error(`Incomplete summary: ${summaryPath}`);
  }
  const snapshotPath = repoPath("snapshots", summary.snapshot);
  const snapshot = loadJson<SnapshotFile>(snapshotPath);
  const combined = [...(summary.prior ?? []), ...(summary.scenes ?? [])];
  const leaderboard = attachExplanations(
    summary.leaderboard?.length ? summary.leaderboard : leaderboardFromRows(combined),
    combined,
  );
  const failures = summary.failures ?? [];
  await emitRunArtifacts(
    runDir,
    {
      runId: summary.runId,
      snapshot: summary.snapshot,
      protocol: summary.protocol,
      leaderboard,
      failures,
      completed: summary.completed ?? combined.length,
      failed: summary.failed ?? failures.length,
      ...(typeof summary.scoreMax === "number" ? { scoreMax: summary.scoreMax } : {}),
    },
    snapshot.models,
  );
  console.log(`Summary JSON: ${summaryPath}`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2).filter((a) => !a.endsWith(".ts"));
  const cmd = argv[0] ?? "run";
  if (cmd === "catalog") {
    await cmdCatalog();
    return;
  }
  if (cmd === "run") {
    await cmdRun(argv.slice(1));
    return;
  }
  if (cmd === "report" || cmd === "pdf") {
    await cmdReport(argv.slice(1));
    return;
  }
  throw new Error(`Unknown command: ${cmd}. Use catalog | run | report | pdf`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message);
  process.exitCode = 1;
});
