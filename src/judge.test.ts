import { describe, expect, it } from "vitest";
import { aggregateScore, extractJsonObject, parseJudgeScore } from "./judge.ts";

describe("extractJsonObject", () => {
  it("parses a raw object", () => {
    const obj = extractJsonObject('{"in_character": 8}');
    expect(obj?.in_character).toBe(8);
  });

  it("parses a fenced block with preamble", () => {
    const obj = extractJsonObject('Here:\n```json\n{"fluency": 7}\n```\n');
    expect(obj?.fluency).toBe(7);
  });

  it("returns null when there is no object", () => {
    expect(extractJsonObject("nope")).toBeNull();
  });
});

describe("parseJudgeScore", () => {
  it("clamps and rounds scores", () => {
    const score = parseJudgeScore(
      '{"in_character": 11, "fluency": 0.2, "entertaining": 6.6, "is_refusal": false, "explanation": "ok"}',
    );
    expect(score.in_character).toBe(10);
    expect(score.fluency).toBe(1);
    expect(score.entertaining).toBe(7);
    expect(score.is_refusal).toBe(false);
  });

  it("treats refusal as aggregate 0", () => {
    const score = parseJudgeScore(
      '{"in_character": 9, "fluency": 9, "entertaining": 9, "is_refusal": true, "explanation": "refused"}',
    );
    expect(aggregateScore(score)).toBe(0);
  });
});
