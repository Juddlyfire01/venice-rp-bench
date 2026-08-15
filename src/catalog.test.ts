import { describe, expect, it } from "vitest";
import { blendedUsd, defaultRunQueue, parseCatalog, rankModels } from "./catalog.ts";

const weights = { input: 0.3, output: 0.7 };

describe("blendedUsd", () => {
  it("weights output more than input", () => {
    expect(blendedUsd({ inputUsd: 1, outputUsd: 0 }, weights)).toBeCloseTo(0.3);
    expect(blendedUsd({ inputUsd: 0, outputUsd: 1 }, weights)).toBeCloseTo(0.7);
  });
});

describe("parseCatalog + rankModels", () => {
  it("parses list envelopes, skips offline, ranks cheapest first", () => {
    const models = parseCatalog(
      {
        data: [
          {
            id: "dear",
            model_spec: {
              name: "Dear",
              offline: false,
              privacy: "private",
              pricing: { input: { usd: 2 }, output: { usd: 8 } },
              capabilities: { supportsReasoning: false, supportsResponseSchema: true },
            },
          },
          {
            id: "cheap",
            model_spec: {
              name: "Cheap",
              offline: false,
              privacy: "private",
              pricing: { input: { usd: 0.1 }, output: { usd: 0.2 } },
              capabilities: {},
            },
          },
          {
            id: "ghost",
            model_spec: {
              name: "Ghost",
              offline: true,
              privacy: "private",
              pricing: { input: { usd: 0.01 }, output: { usd: 0.01 } },
            },
          },
        ],
      },
      weights,
    );
    const ranked = rankModels(models);
    expect(ranked.map((m) => m.id)).toEqual(["cheap", "dear"]);
    expect(ranked[0]?.blendedUsd).toBeCloseTo(0.3 * 0.1 + 0.7 * 0.2);
  });

  it("keeps e2ee ids in the rank table but out of the default run queue", () => {
    const models = parseCatalog(
      {
        data: [
          {
            id: "e2ee-cheap",
            model_spec: {
              offline: false,
              pricing: { input: { usd: 0.01 }, output: { usd: 0.01 } },
            },
          },
          {
            id: "plain",
            model_spec: {
              offline: false,
              pricing: { input: { usd: 1 }, output: { usd: 1 } },
            },
          },
        ],
      },
      weights,
    );
    expect(rankModels(models).map((m) => m.id)).toEqual(["e2ee-cheap", "plain"]);
    expect(defaultRunQueue(models).map((m) => m.id)).toEqual(["plain"]);
  });

  it("accepts a bare array payload", () => {
    const models = parseCatalog(
      [
        {
          id: "solo",
          model_spec: {
            pricing: { input: { usd: 1 }, output: { usd: 1 } },
          },
        },
      ],
      weights,
    );
    expect(models).toHaveLength(1);
    expect(models[0]?.id).toBe("solo");
  });
});
