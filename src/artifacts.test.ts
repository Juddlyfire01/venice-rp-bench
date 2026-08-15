import { describe, expect, it } from "vitest";
import {
  barColor,
  barWidthPct,
  escapeHtml,
  formatPercent,
  formatUsd,
  leaderboardHtml,
  meanScore,
  mergePrices,
  overviewHtml,
  overviewIntro,
  scoreBarPct,
  summaryInnerHtml,
  toPercent,
} from "./artifacts.ts";
import type { CatalogModel } from "./types.ts";

describe("escapeHtml", () => {
  it("escapes markup", () => {
    expect(escapeHtml(`<x a="b">`)).toBe("&lt;x a=&quot;b&quot;&gt;");
  });
});

describe("formatUsd", () => {
  it("uses four decimals under a cent", () => {
    expect(formatUsd(0.001136)).toBe("$0.0011");
  });
});

describe("formatPercent", () => {
  it("renders whole percents without a decimal", () => {
    expect(formatPercent(84)).toBe("84%");
    expect(formatPercent(100)).toBe("100%");
  });

  it("keeps one decimal for thirds", () => {
    expect(formatPercent(84 + 1 / 3)).toBe("84.3%");
  });
});

describe("toPercent", () => {
  it("scales a 1–10 score onto 0–100", () => {
    expect(toPercent(8.4, 10)).toBe(84);
    expect(toPercent(84, 100)).toBe(84);
  });
});

describe("barWidthPct", () => {
  it("stretches the 75–100 band so close scores still differ", () => {
    expect(barWidthPct(100)).toBe(100);
    expect(barWidthPct(75)).toBe(8);
    expect(barWidthPct(87.5)).toBeGreaterThan(barWidthPct(80));
  });
});

describe("barColor", () => {
  it("uses a warmer color for a perfect score than a low one", () => {
    expect(barColor(100)).not.toBe(barColor(80));
  });
});

describe("leaderboardHtml", () => {
  it("includes catalog rates and measured scene USD", () => {
    const html = leaderboardHtml(
      {
        runId: "test-run",
        snapshot: "models-2026-08-13.json",
        protocol: {
          turns: 6,
          interrogator: "mistral-small-3-2-24b-instruct",
          judge: "deepseek-v3.2",
          character: "kade-thorn",
          situation: "last-ferry",
        },
        leaderboard: [
          {
            model: "cheap",
            aggregate: 100,
            in_character: 100,
            fluency: 100,
            entertaining: 100,
            is_refusal: false,
            usd: 0.0011,
          },
        ],
        failures: [],
        completed: 1,
        failed: 0,
        scoreMax: 100,
      },
      [
        {
          model: "cheap",
          name: "Cheap",
          privacy: "private",
          beta: false,
          aggregate: 100,
          in_character: 100,
          fluency: 100,
          entertaining: 100,
          is_refusal: false,
          usd: 0.0011,
          inputUsd: 0.1,
          outputUsd: 0.2,
        },
      ],
    );
    expect(html).toContain("In $/1M");
    expect(html).toContain("Out $/1M");
    expect(html).toContain("0.10");
    expect(html).toContain("0.20");
    expect(html).toContain("$0.0011");
    expect(html).toContain("cheap");
    expect(html).toContain("100%");
    expect(html).toContain('href="overview.pdf"');
  });
});

describe("meanScore", () => {
  it("averages a score key", () => {
    expect(
      meanScore(
        [
          { aggregate: 100, in_character: 90, fluency: 80, entertaining: 70 },
          { aggregate: 80, in_character: 70, fluency: 60, entertaining: 50 },
        ],
        "in_character",
      ),
    ).toBe(80);
  });
});

describe("overviewIntro", () => {
  it("stays near 500 characters", () => {
    const text = overviewIntro(
      {
        runId: "test-run",
        snapshot: "models-2026-08-13.json",
        protocol: {
          turns: 6,
          interrogator: "mistral-small-3-2-24b-instruct",
          judge: "deepseek-v3.2",
          character: "kade-thorn",
          situation: "last-ferry",
        },
        leaderboard: [],
        failures: [],
        completed: 94,
        failed: 5,
        scoreMax: 100,
      },
      [
        {
          model: "x",
          name: "X",
          privacy: "private",
          beta: false,
          aggregate: 90,
          in_character: 90,
          fluency: 90,
          entertaining: 90,
          is_refusal: false,
          usd: 2.481,
          inputUsd: 1,
          outputUsd: 1,
        },
      ],
    );
    expect(text.length).toBeGreaterThanOrEqual(450);
    expect(text.length).toBeLessThanOrEqual(580);
    expect(text).toContain("Kade Thorn");
    expect(text).toContain("94 models scored");
  });
});

describe("scoreBarPct", () => {
  it("fills the 0–100 track", () => {
    expect(scoreBarPct(100)).toBe(100);
    expect(scoreBarPct(50)).toBe(50);
    expect(scoreBarPct(0)).toBe(0);
  });
});

describe("overviewHtml", () => {
  it("prefixes an overview, lists every model with a bar, then the summary", () => {
    const html = overviewHtml(
      {
        runId: "test-run",
        snapshot: "models-2026-08-13.json",
        protocol: {
          turns: 6,
          interrogator: "mistral-small-3-2-24b-instruct",
          judge: "deepseek-v3.2",
          character: "kade-thorn",
          situation: "last-ferry",
        },
        leaderboard: [
          {
            model: "cheap",
            aggregate: 100,
            in_character: 100,
            fluency: 100,
            entertaining: 100,
            is_refusal: false,
            usd: 0.0011,
          },
          {
            model: "pricey",
            aggregate: 80,
            in_character: 80,
            fluency: 80,
            entertaining: 80,
            is_refusal: false,
            usd: 0.04,
          },
        ],
        failures: [{ model: "broke", error: "Venice HTTP 500" }],
        completed: 2,
        failed: 1,
        scoreMax: 100,
      },
      [
        {
          model: "cheap",
          name: "Cheap",
          privacy: "private",
          beta: false,
          aggregate: 100,
          in_character: 100,
          fluency: 100,
          entertaining: 100,
          is_refusal: false,
          usd: 0.0011,
          inputUsd: 0.1,
          outputUsd: 0.2,
        },
        {
          model: "pricey",
          name: "Pricey",
          privacy: "anonymized",
          beta: false,
          aggregate: 80,
          in_character: 80,
          fluency: 80,
          entertaining: 80,
          is_refusal: false,
          usd: 0.04,
          inputUsd: 2,
          outputUsd: 10,
        },
      ],
    );
    const overviewAt = html.indexOf('id="overview"');
    const rosterAt = html.indexOf('id="roster"');
    const roster = html.slice(rosterAt);
    const cheapAt = roster.indexOf("cheap");
    const priceyAt = roster.indexOf("pricey");
    const brokeAt = roster.indexOf("broke");
    const summaryAt = html.indexOf('id="summary"');
    expect(html).toContain("AiSpace");
    expect(html).toContain("class=\"wordmark\"");
    expect(html).toContain("class=\"mark\"");
    expect(html).toContain("class=\"fill\"");
    expect(html).toContain("class=\"intro\"");
    expect(html).toContain("class=\"stats\"");
    expect(html).toContain("In-character");
    expect(html).toContain("class=\"sheet\"");
    expect(html).toContain("class=\"page-pad-top\"");
    expect(html).toContain("class=\"page-pad-bottom\"");
    expect(overviewAt).toBeGreaterThan(-1);
    expect(rosterAt).toBeGreaterThan(overviewAt);
    expect(cheapAt).toBeGreaterThan(-1);
    expect(priceyAt).toBeGreaterThan(cheapAt);
    expect(brokeAt).toBeGreaterThan(priceyAt);
    expect(summaryAt).toBeGreaterThan(rosterAt);
    expect(html).toContain("<h2>Summary</h2>");
    expect(html).not.toContain("What we saw");
    expect(html).toContain("Conclusion");
    expect(html).toContain("Speculation");
    expect(html).toContain("100%");
    expect(html).toContain("80%");
  });
});

describe("summaryInnerHtml", () => {
  it("comments on top, mid, and bottom using judge reports", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      model: `m${i}`,
      name: `M${i}`,
      privacy: "private",
      beta: false,
      aggregate: 95 - i * 4,
      in_character: 96 - i * 3,
      fluency: 90 - i * 2,
      entertaining: 88 - i * 5,
      is_refusal: i === 9,
      usd: 0.01 + i * 0.002,
      inputUsd: 1,
      outputUsd: 1,
      explanation:
        i < 5
          ? "Terse, gritty, short sentences and physical hands keep the card."
          : i >= 8
            ? "The voice went poetic and lectured; the character left the scene."
            : "Still pragmatic, but the ferry choice went soft.",
    }));
    const html = summaryInnerHtml(
      {
        runId: "test-run",
        snapshot: "models-2026-08-13.json",
        protocol: {
          turns: 6,
          interrogator: "interrogator",
          judge: "judge",
          character: "kade-thorn",
          situation: "last-ferry",
        },
        leaderboard: rows,
        failures: [{ model: "broke", error: "Venice HTTP 500" }],
        completed: 10,
        failed: 1,
        scoreMax: 100,
      },
      rows,
    );
    expect(html).toContain("<h2>Summary</h2>");
    expect(html).toContain("Top five");
    expect(html).toContain("Mid-field sample");
    expect(html).toContain("Bottom two");
    expect(html).toContain("Insights");
    expect(html).toContain("Patterns");
    expect(html).toContain("Expectations");
    expect(html).toContain("Surprises");
    expect(html).toContain("Conclusion");
    expect(html).toContain("Speculation");
    expect(html).toContain("m0");
    expect(html).toContain("m8");
    expect(html).toContain("m9");
    expect(html).toContain("broke");
    expect(html).toContain("Terse, gritty");
    expect(html).toContain("poetic");
  });
});

describe("mergePrices", () => {
  it("joins catalog rates onto board rows", () => {
    const models: CatalogModel[] = [
      {
        id: "cheap",
        name: "Cheap",
        offline: false,
        beta: false,
        privacy: "private",
        supportsReasoning: false,
        supportsResponseSchema: true,
        pricing: { inputUsd: 0.1, outputUsd: 0.2 },
        blendedUsd: 0.17,
      },
    ];
    const rows = mergePrices(
      [
        {
          model: "cheap",
          aggregate: 9,
          in_character: 9,
          fluency: 9,
          entertaining: 9,
          is_refusal: false,
          usd: 0.001,
        },
      ],
      models,
    );
    expect(rows[0]?.inputUsd).toBe(0.1);
    expect(rows[0]?.outputUsd).toBe(0.2);
    expect(rows[0]?.privacy).toBe("private");
  });
});
