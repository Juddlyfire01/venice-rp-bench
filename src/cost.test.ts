import { describe, expect, it } from "vitest";
import { projectCatalogUsd, usdForUsage } from "./cost.ts";
import type { CatalogModel } from "./types.ts";

function model(id: string, inputUsd: number, outputUsd: number): CatalogModel {
  return {
    id,
    name: id,
    offline: false,
    beta: false,
    privacy: "private",
    supportsReasoning: false,
    supportsResponseSchema: true,
    pricing: { inputUsd, outputUsd },
    blendedUsd: 0.3 * inputUsd + 0.7 * outputUsd,
  };
}

describe("usdForUsage", () => {
  it("prices per million tokens", () => {
    expect(
      usdForUsage(
        { promptTokens: 1_000_000, completionTokens: 500_000 },
        { inputUsd: 1, outputUsd: 2 },
      ),
    ).toBeCloseTo(2);
  });
});

describe("projectCatalogUsd", () => {
  it("keeps interrogator and judge rates fixed while player rate varies", () => {
    const tokens = {
      player: { promptTokens: 1_000_000, completionTokens: 0 },
      interrogator: { promptTokens: 1_000_000, completionTokens: 0 },
      judge: { promptTokens: 1_000_000, completionTokens: 0 },
    };
    const interrogator = model("inter", 1, 0);
    const judge = model("judge", 2, 0);
    const players = [model("a", 3, 0), model("b", 4, 0)];
    const out = projectCatalogUsd(tokens, players, interrogator, judge);
    expect(out[0]?.estimatedUsd).toBeCloseTo(3 + 1 + 2);
    expect(out[1]?.estimatedUsd).toBeCloseTo(4 + 1 + 2);
  });
});
