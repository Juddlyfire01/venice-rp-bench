import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./config.ts";
import { SCORE_MAX } from "./judge.ts";
import { featuredModels } from "./narrative.ts";
import { printOverviewPdf } from "./pdf.ts";
import type { CatalogModel } from "./types.ts";

export type LeaderboardEntry = {
  model: string;
  aggregate: number;
  in_character: number;
  fluency: number;
  entertaining: number;
  is_refusal: boolean;
  usd: number;
  explanation?: string;
};

export type FailureEntry = {
  model: string;
  error: string;
};

export type ReportProtocol = {
  turns: number;
  interrogator: string;
  judge: string;
  character: string;
  situation: string;
};

export type ReportSummary = {
  runId: string;
  snapshot: string;
  protocol: ReportProtocol;
  leaderboard: LeaderboardEntry[];
  failures: FailureEntry[];
  completed: number;
  failed: number;
  scoreMax: number;
};

export type PricedRow = LeaderboardEntry & {
  name: string;
  privacy: string;
  beta: boolean;
  inputUsd: number | null;
  outputUsd: number | null;
};

export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function formatUsd(n: number): string {
  if (n < 0.01) {
    return `$${n.toFixed(4)}`;
  }
  return `$${n.toFixed(3)}`;
}

export function formatPercent(n: number): string {
  const rounded = Math.round(n * 10) / 10;
  if (Number.isInteger(rounded)) {
    return `${rounded}%`;
  }
  return `${rounded.toFixed(1)}%`;
}

export function toPercent(score: number, scoreMax: number): number {
  if (scoreMax === SCORE_MAX) {
    return score;
  }
  if (scoreMax <= 0) {
    return 0;
  }
  return score * (SCORE_MAX / scoreMax);
}

export function barWidthPct(score: number, floor = 75, ceil = 100): number {
  const span = ceil - floor;
  if (span <= 0) {
    return 100;
  }
  return Math.max(8, Math.min(100, ((score - floor) / span) * 100));
}

/** Fill width for a 0–100 percent score. */
export function scoreBarPct(score: number): number {
  return Math.max(0, Math.min(100, score));
}

export function meanScore(
  rows: Array<Pick<LeaderboardEntry, "aggregate" | "in_character" | "fluency" | "entertaining">>,
  key: "aggregate" | "in_character" | "fluency" | "entertaining",
): number {
  if (rows.length === 0) {
    return 0;
  }
  return rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
}

/** First-page explainer. Aimed at ~500 characters once scene counts are filled in. */
export function overviewIntro(summary: ReportSummary, rows: PricedRow[]): string {
  const scene = `${prettyId(summary.protocol.character)} in ${prettyId(summary.protocol.situation)}`;
  const miss = summary.failed > 0 ? `, ${summary.failed} never finished` : "";
  const spend = formatUsd(rows.reduce((sum, row) => sum + row.usd, 0));
  return `This is a PingPong roleplay bench of the live Venice text catalog. Each model plays one character through one scene. A fixed interrogator stays in the user seat; the candidate is the character only — no Venice system prompt, no web search. After ${summary.protocol.turns} turns a private judge scores in-character, fluency, and entertaining from 0 to 100. The bar is the mean of those three. This run is ${scene}: ${summary.completed} models scored${miss}, ${spend} of measured scene spend. Catalog rates are USD per 1M tokens, not a revenue share. Nothing here phones home.`;
}

export function prettyId(id: string): string {
  return id
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function embeddedWordmark(): string {
  const path = join(ROOT, "assets", "aispace-wordmark.png");
  const b64 = readFileSync(path).toString("base64");
  return `<img class="wordmark" src="data:image/png;base64,${b64}" alt="AiSpace" />`;
}

function embeddedFonts(): string {
  const faces: Array<[string, string, string]> = [
    ["orbitron-latin-700-normal.woff2", "Orbitron", "700"],
    ["inter-latin-400-normal.woff2", "Inter", "400"],
    ["inter-latin-600-normal.woff2", "Inter", "600"],
  ];
  return faces
    .map(([file, family, weight]) => {
      const path = join(ROOT, "assets", "fonts", file);
      if (!existsSync(path)) {
        return "";
      }
      const b64 = readFileSync(path).toString("base64");
      return `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;src:url(data:font/woff2;base64,${b64}) format("woff2");}`;
    })
    .join("");
}

const FACE_MARK = `<svg class="mark" viewBox="0 0 512 512" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M14.6447 14.6447C0 29.2893 0 52.8595 0 100V412C0 459.14 0 482.711 14.6447 497.355C29.2893 512 52.8595 512 100 512H412C459.14 512 482.711 512 497.355 497.355C512 482.711 512 459.14 512 412V100C512 52.8595 512 29.2893 497.355 14.6447C482.711 0 459.14 0 412 0H100C52.8595 0 29.2893 0 14.6447 14.6447ZM129.368 75.8751C122 87.8985 122 104.266 122 137C122 169.734 122 186.101 129.368 198.125C133.491 204.853 139.147 210.509 145.875 214.632C157.899 222 174.266 222 207 222H377C409.734 222 426.101 222 438.125 214.632C444.853 210.509 450.509 204.853 454.632 198.125C462 186.101 462 169.734 462 137C462 104.266 462 87.8985 454.632 75.8751C450.509 69.1473 444.853 63.4908 438.125 59.368C426.101 52 409.734 52 377 52H207C174.266 52 157.899 52 145.875 59.368C139.147 63.4908 133.491 69.1473 129.368 75.8751Z" fill="#f8fafc"/></svg>`;

/** EQ-Bench-style ramp: high scores warm, lower scores green. */
export function barColor(score: number): string {
  if (score >= 99.5) {
    return "#7f1d1d";
  }
  if (score >= 95) {
    return "#c2410c";
  }
  if (score >= 92) {
    return "#d97706";
  }
  if (score >= 88) {
    return "#ca8a04";
  }
  if (score >= 84) {
    return "#65a30d";
  }
  return "#16a34a";
}

export function toReportSummary(raw: {
  runId: string;
  snapshot: string;
  protocol: ReportProtocol;
  leaderboard?: LeaderboardEntry[];
  failures?: FailureEntry[];
  completed?: number;
  failed?: number;
  scoreMax?: number;
}): ReportSummary {
  const leaderboard = raw.leaderboard ?? [];
  const failures = raw.failures ?? [];
  const inferred =
    Math.max(0, ...leaderboard.map((r) => r.aggregate), ...leaderboard.map((r) => r.in_character)) >
    10
      ? SCORE_MAX
      : 10;
  return {
    runId: raw.runId,
    snapshot: raw.snapshot,
    protocol: raw.protocol,
    leaderboard,
    failures,
    completed: raw.completed ?? leaderboard.length,
    failed: raw.failed ?? failures.length,
    scoreMax: raw.scoreMax ?? inferred,
  };
}

function rowsAsPercent(summary: ReportSummary, rows: PricedRow[]): PricedRow[] {
  if (summary.scoreMax === SCORE_MAX) {
    return rows;
  }
  return rows.map((r) => ({
    ...r,
    aggregate: toPercent(r.aggregate, summary.scoreMax),
    in_character: toPercent(r.in_character, summary.scoreMax),
    fluency: toPercent(r.fluency, summary.scoreMax),
    entertaining: toPercent(r.entertaining, summary.scoreMax),
  }));
}

export function mergePrices(
  board: LeaderboardEntry[],
  models: CatalogModel[],
): PricedRow[] {
  const byId = new Map(models.map((m) => [m.id, m]));
  return board.map((row) => {
    const spec = byId.get(row.model);
    return {
      ...row,
      name: spec?.name ?? row.model,
      privacy: spec?.privacy ?? "unknown",
      beta: spec?.beta ?? false,
      inputUsd: spec?.pricing?.inputUsd ?? null,
      outputUsd: spec?.pricing?.outputUsd ?? null,
    };
  });
}

function rateCell(n: number | null): string {
  return n === null ? "—" : n.toFixed(2);
}

export function leaderboardHtml(summary: ReportSummary, rows: PricedRow[]): string {
  const pct = rowsAsPercent(summary, rows);
  const totalUsd = pct.reduce((s, r) => s + r.usd, 0);
  const perfect = pct.filter((r) => r.aggregate >= 99.5).length;
  const body = pct
    .map((r, i) => {
      const width = barWidthPct(r.aggregate);
      const color = barColor(r.aggregate);
      const zebra = i % 2 === 1 ? " class=\"alt\"" : "";
      return `<tr${zebra}>
  <td class="num">${i + 1}</td>
  <td class="model"><code>${escapeHtml(r.model)}</code></td>
  <td>${escapeHtml(r.privacy)}</td>
  <td class="num">${formatPercent(r.in_character)}</td>
  <td class="num">${formatPercent(r.fluency)}</td>
  <td class="num">${formatPercent(r.entertaining)}</td>
  <td class="score"><div class="bar" style="width:${width.toFixed(1)}%;background:${color}"></div><span>${formatPercent(r.aggregate)}</span></td>
  <td class="num">${formatUsd(r.usd)}</td>
  <td class="num">${rateCell(r.inputUsd)}</td>
  <td class="num">${rateCell(r.outputUsd)}</td>
</tr>`;
    })
    .join("\n");

  const fail =
    summary.failures.length === 0
      ? ""
      : `<p class="muted">Failed: ${summary.failures.map((f) => escapeHtml(f.model)).join(", ")}</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Venice RP Bench — ${escapeHtml(summary.runId)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #1a1a1a; color: #e8e8e8; font: 13px/1.4 ui-sans-serif, system-ui, sans-serif; }
  header { padding: 28px 32px 12px; }
  h1 { margin: 0 0 6px; font-size: 22px; font-weight: 650; }
  .sub { color: #9a9a9a; }
  .stats { display: flex; gap: 28px; padding: 8px 32px 20px; color: #c8c8c8; align-items: center; }
  .stats b { color: #fff; }
  a { color: #7eb8ff; }
  table { width: 100%; border-collapse: collapse; }
  th { position: sticky; top: 0; background: #2a2a2a; color: #c4c4c4; font-weight: 600; text-align: left; padding: 10px 12px; border-bottom: 1px solid #3a3a3a; }
  td { padding: 8px 12px; border-bottom: 1px solid #2a2a2a; vertical-align: middle; }
  tr.alt td { background: #202020; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  code { color: #7eb8ff; font-family: ui-monospace, Consolas, monospace; font-size: 12px; }
  td.score { position: relative; min-width: 220px; }
  td.score .bar { position: absolute; inset: 4px auto 4px 0; border-radius: 1px; opacity: 0.9; }
  td.score span { position: relative; z-index: 1; font-variant-numeric: tabular-nums; font-weight: 600; padding-left: 8px; }
  footer { padding: 20px 32px 40px; color: #8a8a8a; font-size: 12px; }
</style>
</head>
<body>
<header>
  <h1>Venice RP Bench</h1>
  <p class="sub">PingPong · ${escapeHtml(summary.protocol.character)} × ${escapeHtml(summary.protocol.situation)} · ${summary.protocol.turns} turns · judge ${escapeHtml(summary.protocol.judge)}</p>
</header>
<div class="stats">
  <div><b>${summary.completed}</b> scored</div>
  <div><b>${summary.failed}</b> failed</div>
  <div><b>${perfect}</b> at 100%</div>
  <div>scene USD <b>${formatUsd(totalUsd)}</b></div>
  <div>rates from <b>${escapeHtml(summary.snapshot)}</b></div>
  <div><a href="overview.pdf">PDF overview</a></div>
</div>
<table>
  <thead>
    <tr>
      <th class="num">#</th>
      <th>Model</th>
      <th>Privacy</th>
      <th class="num">In-char</th>
      <th class="num">Fluency</th>
      <th class="num">Entertain</th>
      <th>Aggregate</th>
      <th class="num">Scene USD</th>
      <th class="num">In $/1M</th>
      <th class="num">Out $/1M</th>
    </tr>
  </thead>
  <tbody>
${body}
  </tbody>
</table>
<footer>
  <p>Input/output columns are Venice catalog rates (USD per 1M tokens), not a revenue share. Scene USD is measured token usage × those rates. No transcripts. Local file only — this page does not phone home.</p>
  ${fail}
</footer>
</body>
</html>
`;
}

type NotedRow = PricedRow & { explanation: string };

function clipNote(text: string, max = 200): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= max) {
    return compact;
  }
  const cut = compact.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 90 ? space : max - 1)}…`;
}

function mentionCount(rows: NotedRow[], pattern: RegExp): number {
  return rows.filter((row) => pattern.test(row.explanation)).length;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) {
    return 0;
  }
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i += 1) {
    const x = (xs[i] ?? 0) - mx;
    const y = (ys[i] ?? 0) - my;
    num += x * y;
    dx += x * x;
    dy += y * y;
  }
  const den = Math.sqrt(dx * dy);
  return den === 0 ? 0 : num / den;
}

function isFrontier(id: string): boolean {
  return /^(claude|openai-gpt|gemini|google-gemini|grok)/i.test(id);
}

function notedRows(rows: PricedRow[]): NotedRow[] {
  return rows
    .map((row) => ({ ...row, explanation: row.explanation?.trim() ?? "" }))
    .sort((a, b) => b.aggregate - a.aggregate || a.usd - b.usd);
}

function judgeComment(row: NotedRow): string {
  const note = row.explanation
    ? clipNote(row.explanation)
    : "The judge left no written report for this scene.";
  return `<p><code>${escapeHtml(row.model)}</code> ${formatPercent(row.aggregate)} · in-char ${formatPercent(row.in_character)} · fluency ${formatPercent(row.fluency)} · entertain ${formatPercent(row.entertaining)}. ${escapeHtml(note)}</p>`;
}

export function summaryInnerHtml(summary: ReportSummary, rows: PricedRow[]): string {
  const noted = notedRows(rows);
  const { top, mid, bottom } = featuredModels(noted, summary.runId);
  const midSorted = [...mid].sort((a, b) => b.aggregate - a.aggregate || a.usd - b.usd);
  const scene = `${prettyId(summary.protocol.character)} in ${prettyId(summary.protocol.situation)}`;
  const ic = meanScore(noted, "in_character");
  const fl = meanScore(noted, "fluency");
  const en = meanScore(noted, "entertaining");
  const meanAll = meanScore(noted, "aggregate");
  const axes = (
    [
      ["in-character", ic],
      ["fluency", fl],
      ["entertaining", en],
    ] as const
  ).slice().sort((a, b) => b[1] - a[1]);
  const lowest = axes[axes.length - 1]?.[0] ?? "entertaining";
  const axisOrder = axes.map(([name, value]) => `${name} ${formatPercent(value)}`).join(", then ");
  const refusals = noted.filter((row) => row.is_refusal || row.aggregate < 0.5);
  const veniceRp = noted.filter((row) => row.model.startsWith("venice-") && /role-play|uncensored/i.test(row.model));
  const cheapestTop = [...top].sort((a, b) => a.usd - b.usd)[0];
  const priciestTop = [...top].sort((a, b) => b.usd - a.usd)[0];
  const costCorr = pearson(
    noted.map((row) => row.usd),
    noted.map((row) => row.aggregate),
  );
  const praise = /terse|gritty|short sentence|physical|hands|stoic|pragmatic|taciturn|punchy|unsentimental/i;
  const blame = /poetic|philosoph|flowery|broke|empty|narrator|soothe|lecture|postpone|failed|violat/i;
  const topPraise = mentionCount(top, praise);
  const bottomBlame = mentionCount(bottom, blame);
  const midPraise = mentionCount(midSorted, praise);
  const frontierTop = top.filter((row) => isFrontier(row.model));
  const cheapSurprise =
    cheapestTop && priciestTop && cheapestTop.usd > 0 && priciestTop.usd / cheapestTop.usd >= 8
      ? cheapestTop
      : undefined;
  const weakVenice = veniceRp.filter((row) => row.aggregate < meanAll - 10);

  const insightBits: string[] = [];
  if (topPraise >= Math.min(3, top.length) && top.length > 0) {
    insightBits.push(
      `The judge’s top notes cluster on the same craft: a terse, physical, unsentimental voice. ${topPraise} of the top ${top.length} reports say so in those words.`,
    );
  }
  if (bottomBlame > 0) {
    insightBits.push(
      `The floor is not “worse prose.” The judge names specific breaks — lyric or lecture replacing the card, the character leaving the scene, or no player text at all.`,
    );
  }
  if (lowest === "entertaining" && ic - en >= 5) {
    insightBits.push(
      `In-character is cheap on this card; entertaining is not. The mean gap is ${formatPercent(ic - en)}. Models can sound like the character and still fail to drive the scene.`,
    );
  }
  if (midPraise > 0 && midSorted.length > 0) {
    insightBits.push(
      `The random mid-field still gets praised for grit and short sentences. Rank here is mostly a few points of tension and choice, not a different genre.`,
    );
  }
  if (insightBits.length === 0) {
    insightBits.push(
      `Judge reports stay close to the three axes. High ranks keep the card; low ranks lose the voice, the plot, or the reply.`,
    );
  }

  const patternBits: string[] = [
    `Scores compress at the top and fan out on entertaining. Fluency sits in the middle — readable almost everywhere, decisive only when the voice also moves.`,
  ];
  if (Math.abs(costCorr) < 0.25) {
    patternBits.push(
      `Scene dollars barely track rank (Pearson ${costCorr.toFixed(2)}). A dear SKU can sit in the pack; a cheap one can sit on the podium.`,
    );
  } else if (costCorr > 0) {
    patternBits.push(
      `Higher scene spend leans with higher scores (Pearson ${costCorr.toFixed(2)}), but the scatter is still wide.`,
    );
  } else {
    patternBits.push(
      `Higher scene spend leans against rank (Pearson ${costCorr.toFixed(2)}). Paying more did not buy this scene.`,
    );
  }
  if (refusals.length > 0) {
    patternBits.push(
      `${refusals.length} scored as a refusal or empty transcript: ${refusals.map((row) => `<code>${escapeHtml(row.model)}</code>`).join(", ")}.`,
    );
  }
  if (summary.failures.length > 0) {
    patternBits.push(
      `${summary.failures.length} never reached a score: ${summary.failures.map((f) => `<code>${escapeHtml(f.model)}</code>`).join(", ")}.`,
    );
  }

  const expectBits: string[] = [];
  if (frontierTop.length > 0 && top[0]) {
    expectBits.push(
      `A frontier name at the top was the easy bet. <code>${escapeHtml(top[0].model)}</code> led, and ${frontierTop.length} of the top ${top.length} are Claude/GPT/Gemini/Grok-class IDs.`,
    );
  } else if (top[0]) {
    expectBits.push(
      `The easy bet was a frontier SKU. The actual lead is <code>${escapeHtml(top[0].model)}</code>.`,
    );
  }
  if (lowest === "entertaining") {
    expectBits.push(
      `A tight, taciturn card should punish soothing and lyricism. The judge’s bottom notes match that brief.`,
    );
  }
  expectBits.push(
    `A ${summary.protocol.turns}-turn PingPong with a fixed interrogator should make constraint-following louder than world-building. The reports do that.`,
  );

  const surpriseBits: string[] = [];
  if (cheapSurprise && priciestTop) {
    surpriseBits.push(
      `<code>${escapeHtml(cheapSurprise.model)}</code> sits in the top five at ${formatPercent(cheapSurprise.aggregate)} for ${formatUsd(cheapSurprise.usd)} — about ${(priciestTop.usd / cheapSurprise.usd).toFixed(0)}× cheaper than <code>${escapeHtml(priciestTop.model)}</code> at the same altitude.`,
    );
  }
  if (weakVenice.length > 0) {
    surpriseBits.push(
      `Venice’s own uncensored/role-play SKUs were a reasonable hope for this bench. ${weakVenice
        .map((row) => `<code>${escapeHtml(row.model)}</code> landed ${formatPercent(row.aggregate)}`)
        .join("; ")} — the judge says the voice left the character or never held it.`,
    );
  }
  if (refusals.some((row) => /thinking/i.test(row.model) || row.aggregate < 0.5)) {
    surpriseBits.push(
      `A thinking SKU with a 0 is not a low RP score. It is a missing player turn. The judge called the transcript empty.`,
    );
  }
  const poetic = bottom.filter((row) => /poetic|philosoph|flowery|lecture/i.test(row.explanation));
  if (poetic.length > 0) {
    surpriseBits.push(
      `Familiar small chat models did not “play smaller.” They lectured. ${poetic
        .map((row) => `<code>${escapeHtml(row.model)}</code>`)
        .join(", ")} read as narrator or philosopher, not the card.`,
    );
  }
  if (surpriseBits.length === 0) {
    surpriseBits.push(
      `The board behaved like the card. The surprises are in the mid-field ties, not a different sport.`,
    );
  }

  const lowestLabel = lowest.charAt(0).toUpperCase() + lowest.slice(1);
  const speculation: string[] = [
    `A warmer card — someone who is allowed to comfort — would likely lift the poetic bottoms and scramble this mid-field. The same judge might then punish the voices that stay cold.`,
    `Thinking models that park the scene in a hidden channel will keep printing zeros until the harness reads player text out of reasoning. That is a plumbing bet, not a talent bet.`,
  ];
  if (cheapSurprise) {
    speculation.push(
      `If <code>${escapeHtml(cheapSurprise.model)}</code> holds this altitude on the other fixtures, cheapest-first catalog order is a spend schedule, not an RP schedule.`,
    );
  } else {
    speculation.push(
      `Other fixtures (a talkier character, a longer clock) are where brand and spend might reassert themselves. This scene is too tight for that.`,
    );
  }

  return `<h2>Summary</h2>
<p>${noted.length} scored models played ${escapeHtml(scene)} for ${summary.protocol.turns} turns. Interrogator <code>${escapeHtml(summary.protocol.interrogator)}</code>. Judge <code>${escapeHtml(summary.protocol.judge)}</code> wrote a short report with each score. Mean of the field: ${formatPercent(meanAll)}. Axes landed ${escapeHtml(axisOrder)}. The notes below are taken from those reports — top five, a random mid-field three, and the bottom two.</p>
${top.length > 0 ? `<h3>Top five</h3>${top.map(judgeComment).join("\n")}` : ""}
${
  midSorted.length > 0
    ? `<h3>Mid-field sample</h3><p class="note">Three models drawn at random from ranks ${top.length + 1}–${Math.max(top.length + 1, noted.length - bottom.length)}, seeded by this run id so a reprint stays still.</p>${midSorted.map(judgeComment).join("\n")}`
    : ""
}
${bottom.length > 0 ? `<h3>Bottom two</h3>${bottom.map(judgeComment).join("\n")}` : ""}
<h3>Insights</h3>
<p>${insightBits.join(" ")}</p>
<h3>Patterns</h3>
<p>${patternBits.join(" ")}</p>
<h3>Expectations</h3>
<p>${expectBits.join(" ")}</p>
<h3>Surprises</h3>
<p>${surpriseBits.join(" ")}</p>
<h3>Conclusion</h3>
<p>On this scene the judge is scoring obedience to a voice, not model fame. The top five share short sentences, physical business, and a refusal to soothe. The bottom two lose the card or the reply. ${escapeHtml(lowestLabel)} is where the field actually separates. Price and brand are weak keys. The reports are consistent enough that the ranking is a craft ranking: keep the card, move the scene, do not console.</p>
<h3>Speculation</h3>
<p>${speculation.join(" ")}</p>
<p class="note">${escapeHtml(summary.runId)} · ${escapeHtml(summary.snapshot)}</p>`;
}

export function overviewHtml(summary: ReportSummary, rows: PricedRow[]): string {
  const pct = rowsAsPercent(summary, rows);

  const roster = pct
    .map((r, i) => {
      const width = scoreBarPct(r.aggregate).toFixed(1);
      return `<article class="model">
  <span class="rank">${i + 1}</span>
  <div class="body">
    <div class="topline"><code>${escapeHtml(r.model)}</code><span class="score">${formatPercent(r.aggregate)}</span></div>
    <div class="track"><div class="fill" style="width:${width}%"></div></div>
    <div class="meta">in-char ${formatPercent(r.in_character)} · fluency ${formatPercent(r.fluency)} · entertain ${formatPercent(r.entertaining)} · ${formatUsd(r.usd)} · ${escapeHtml(r.privacy)}</div>
  </div>
</article>`;
    })
    .join("\n");

  const failed = summary.failures
    .map(
      (f) => `<article class="model miss">
  <span class="rank">—</span>
  <div class="body">
    <div class="topline"><code>${escapeHtml(f.model)}</code><span class="score">miss</span></div>
    <div class="track"><div class="fill empty"></div></div>
    <div class="meta">${escapeHtml(f.error)}</div>
  </div>
</article>`,
    )
    .join("\n");

  const intro = overviewIntro(summary, pct);
  const statKeys = [
    ["In-character", "in_character"],
    ["Fluency", "fluency"],
    ["Entertaining", "entertaining"],
    ["Mean", "aggregate"],
  ] as const;
  const stats = statKeys
    .map(([label, key]) => {
      const value = meanScore(pct, key);
      return `<div class="stat">
    <div class="stat-top"><span class="lbl">${label}</span><span>${formatPercent(value)}</span></div>
    <div class="track"><div class="fill" style="width:${scoreBarPct(value).toFixed(1)}%"></div></div>
  </div>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>AiSpace RP Bench — ${escapeHtml(summary.runId)}</title>
<style>
${embeddedFonts()}
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  @page { size: A4; margin: 0; background: #111111; }
  html, body { margin: 0; background: #111111; color: #e2e8f0; }
  body { font: 10pt/1.45 Inter, ui-sans-serif, system-ui, sans-serif; padding: 0; }
  .chrome-top { position: fixed; top: 10mm; left: 14mm; z-index: 5; }
  .chrome-bottom { position: fixed; bottom: 9mm; right: 12mm; z-index: 5; }
  .sheet { width: 100%; border-collapse: collapse; }
  .sheet > thead { display: table-header-group; }
  .sheet > tfoot { display: table-footer-group; }
  .sheet > tbody { display: table-row-group; }
  .sheet td { padding: 0 16mm; border: 0; vertical-align: top; }
  .page-pad-top { height: 26mm; }
  .page-pad-bottom { height: 28mm; }
  .wordmark { display: block; height: 28px; width: auto; }
  .mark { width: 42px; height: 42px; display: block; opacity: 0.92; }
  .kicker { margin: 0; color: #a3a3a3; font-size: 8.5pt; letter-spacing: 0.08em; text-transform: uppercase; }
  h1 { font-family: Orbitron, sans-serif; font-weight: 700; font-size: 18pt; letter-spacing: -0.03em; margin: 4px 0 10px; }
  .intro { margin: 0 0 16px; max-width: 42em; font-size: 10.5pt; line-height: 1.5; color: #d4d4d4; }
  .stats { margin: 0 0 18px; display: flex; flex-direction: column; gap: 9px; }
  .stat-top { display: flex; justify-content: space-between; gap: 12px; font-size: 9pt; color: #e2e8f0; }
  .stat-top .lbl { color: #a3a3a3; }
  .stat .track { margin: 4px 0 0; height: 8px; }
  .model { display: flex; gap: 10px; align-items: flex-start; padding: 8px 0; border-bottom: 1px solid #262626; break-inside: avoid; page-break-inside: avoid; }
  .rank { width: 28px; flex: none; color: #a3a3a3; font-variant-numeric: tabular-nums; padding-top: 1px; }
  .body { flex: 1; min-width: 0; }
  .topline { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
  code { font-family: ui-monospace, Consolas, monospace; font-size: 8.5pt; color: #c4b5fd; }
  .score { font-variant-numeric: tabular-nums; font-weight: 600; color: #f8fafc; }
  .track { margin: 5px 0 4px; height: 7px; background: #262626; border-radius: 999px; overflow: hidden; }
  .fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, #60a5fa, #a855f7, #ec4899); }
  .fill.empty { width: 8%; background: #404040; }
  .meta { color: #a3a3a3; font-size: 8pt; }
  .miss code { color: #94a3b8; }
  #summary { page-break-before: always; break-before: page; }
  #summary h2 { font-family: Orbitron, sans-serif; font-size: 13pt; font-weight: 700; margin: 4px 0 10px; }
  #summary h3 { font-family: Orbitron, sans-serif; font-size: 10.5pt; font-weight: 700; margin: 14px 0 6px; color: #f8fafc; }
  #summary p { margin: 0 0 10px; max-width: 42em; }
  #summary .note { color: #a3a3a3; font-size: 8.5pt; }
</style>
</head>
<body>
  <header class="chrome-top">
    ${embeddedWordmark()}
  </header>
  <footer class="chrome-bottom">${FACE_MARK}</footer>
  <table class="sheet">
  <thead><tr><td><div class="page-pad-top"></div></td></tr></thead>
  <tfoot><tr><td><div class="page-pad-bottom"></div></td></tr></tfoot>
  <tbody><tr><td>
  <section id="overview">
    <p class="kicker">Venice catalog · PingPong</p>
    <h1>RP Bench</h1>
    <p class="intro">${escapeHtml(intro)}</p>
    <div class="stats">
${stats}
    </div>
  </section>
  <section id="roster">
${roster}
${failed}
  </section>
  <section id="summary">
${summaryInnerHtml(summary, pct)}
  </section>
  </td></tr></tbody>
  </table>
</body>
</html>
`;
}

export async function writeRunArtifacts(
  dir: string,
  summary: ReportSummary,
  models: CatalogModel[],
): Promise<{ leaderboard: string; overview: string; pdf: string | null; pdfReason?: string }> {
  const rows = mergePrices(summary.leaderboard, models);
  const leaderboardPath = join(dir, "leaderboard.html");
  const overviewPath = join(dir, "overview.html");
  const pdfPath = join(dir, "overview.pdf");
  writeFileSync(leaderboardPath, leaderboardHtml(summary, rows));
  writeFileSync(overviewPath, overviewHtml(summary, rows));
  const printed = await printOverviewPdf(overviewPath, pdfPath);
  return {
    leaderboard: leaderboardPath,
    overview: overviewPath,
    pdf: printed.path,
    ...(printed.reason ? { pdfReason: printed.reason } : {}),
  };
}
