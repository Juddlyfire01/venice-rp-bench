import type { CatalogModel, ModelPricing, TokenUsage } from "./types.ts";

export function usdForUsage(usage: TokenUsage, pricing: ModelPricing): number {
  return (
    (usage.promptTokens / 1_000_000) * pricing.inputUsd +
    (usage.completionTokens / 1_000_000) * pricing.outputUsd
  );
}

export type RoleTokens = {
  player: TokenUsage;
  interrogator: TokenUsage;
  judge: TokenUsage;
};

export type Projection = {
  modelId: string;
  estimatedUsd: number;
};

export function sumUsage(parts: TokenUsage[]): TokenUsage {
  return parts.reduce(
    (acc, u) => ({
      promptTokens: acc.promptTokens + u.promptTokens,
      completionTokens: acc.completionTokens + u.completionTokens,
    }),
    { promptTokens: 0, completionTokens: 0 },
  );
}

/**
 * Estimate one-scene cost for every priced online model using token counts
 * measured on the first run. Interrogator and judge rates stay fixed.
 */
export function projectCatalogUsd(
  tokens: RoleTokens,
  playerModels: CatalogModel[],
  interrogator: CatalogModel,
  judge: CatalogModel,
): Projection[] {
  const interrogatorUsd = interrogator.pricing
    ? usdForUsage(tokens.interrogator, interrogator.pricing)
    : 0;
  const judgeUsd = judge.pricing ? usdForUsage(tokens.judge, judge.pricing) : 0;

  return playerModels.map((m) => {
    const playerUsd = m.pricing ? usdForUsage(tokens.player, m.pricing) : 0;
    return { modelId: m.id, estimatedUsd: playerUsd + interrogatorUsd + judgeUsd };
  });
}
