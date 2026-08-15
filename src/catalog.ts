import type { CatalogModel, ModelPricing } from "./types.ts";

export type RankWeights = {
  input: number;
  output: number;
};

export function blendedUsd(pricing: ModelPricing, weights: RankWeights): number {
  return weights.input * pricing.inputUsd + weights.output * pricing.outputUsd;
}

export function rankModels(models: CatalogModel[]): CatalogModel[] {
  return [...models]
    .filter((m) => !m.offline && m.pricing)
    .sort((a, b) => {
      const av = a.blendedUsd ?? Number.POSITIVE_INFINITY;
      const bv = b.blendedUsd ?? Number.POSITIVE_INFINITY;
      if (av !== bv) {
        return av - bv;
      }
      return a.id.localeCompare(b.id);
    });
}

/** E2EE SKUs need a handshake this CLI does not implement. They stay in snapshots. */
export function isE2eeModel(id: string): boolean {
  return id.startsWith("e2ee-");
}

export function defaultRunQueue(models: CatalogModel[]): CatalogModel[] {
  return rankModels(models).filter((m) => !isE2eeModel(m.id));
}

type RawModel = {
  id?: unknown;
  model_spec?: {
    name?: unknown;
    offline?: unknown;
    betaModel?: unknown;
    beta?: unknown;
    privacy?: unknown;
    capabilities?: {
      supportsReasoning?: unknown;
      supportsResponseSchema?: unknown;
    };
    pricing?: {
      input?: { usd?: unknown };
      output?: { usd?: unknown };
    };
  };
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function parseCatalog(payload: unknown, weights: RankWeights): CatalogModel[] {
  const root = payload;
  let rows: unknown[] = [];
  if (Array.isArray(root)) {
    rows = root;
  } else {
    const obj = asRecord(root);
    if (obj && Array.isArray(obj.data)) {
      rows = obj.data;
    }
  }
  if (rows.length === 0) {
    throw new Error("Unexpected /models response: no data array");
  }

  const models: CatalogModel[] = [];
  for (const row of rows) {
    const raw = row as RawModel;
    if (typeof raw.id !== "string") {
      continue;
    }
    const spec = raw.model_spec ?? {};
    const inputUsd = asNumber(spec.pricing?.input?.usd);
    const outputUsd = asNumber(spec.pricing?.output?.usd);
    const pricing =
      inputUsd !== null && outputUsd !== null ? { inputUsd, outputUsd } : null;
    models.push({
      id: raw.id,
      name: typeof spec.name === "string" ? spec.name : raw.id,
      offline: spec.offline === true,
      beta: spec.betaModel === true || spec.beta === true,
      privacy: typeof spec.privacy === "string" ? spec.privacy : "unknown",
      supportsReasoning: spec.capabilities?.supportsReasoning === true,
      supportsResponseSchema: spec.capabilities?.supportsResponseSchema === true,
      pricing,
      blendedUsd: pricing ? blendedUsd(pricing, weights) : null,
    });
  }
  return models;
}

export function pricesMarkdown(ranked: CatalogModel[]): string {
  const lines = [
    "# Venice text model prices",
    "",
    "Ranked cheapest-first by blended USD: `0.3 * input + 0.7 * output` per 1M tokens.",
    "Source: `GET /api/v1/models?type=text`. Offline models omitted from the rank table.",
    "`e2ee-*` IDs are listed here but skipped in the default `npm run run` queue (this CLI has no E2EE handshake).",
    "",
    "| Rank | ID | Name | Input $/1M | Output $/1M | Blended | Privacy | Beta |",
    "| ---: | --- | --- | ---: | ---: | ---: | --- | --- |",
  ];
  ranked.forEach((m, i) => {
    const p = m.pricing;
    lines.push(
      `| ${i + 1} | \`${m.id}\` | ${m.name} | ${p ? p.inputUsd : "—"} | ${p ? p.outputUsd : "—"} | ${m.blendedUsd?.toFixed(4) ?? "—"} | ${m.privacy} | ${m.beta ? "yes" : ""} |`,
    );
  });
  lines.push("");
  return lines.join("\n");
}
