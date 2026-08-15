import { describe, expect, it } from "vitest";
import {
  aggregateScore,
  extractJsonObject,
  judgeRawText,
  judgeSystemPrompt,
  parseJudgeScore,
} from "./judge.ts";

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

  it("takes the last score object after a thinking draft", () => {
    const obj = extractJsonObject(
      [
        '{"in_character": 1, "fluency": 1, "entertaining": 1, "is_refusal": false, "explanation": "draft"}',
        '{"in_character": 80, "fluency": 70, "entertaining": 75, "is_refusal": false, "explanation": "final"}',
      ].join("\n"),
    );
    expect(obj?.in_character).toBe(80);
    expect(obj?.explanation).toBe("final");
  });

  it("ignores think blocks and reads the trailing JSON", () => {
    const obj = extractJsonObject(
      '<think>{"in_character": 1, "fluency": 1, "entertaining": 1, "is_refusal": false, "explanation": "draft"}</think>\n{"in_character": 82, "fluency": 70, "entertaining": 74, "is_refusal": false, "explanation": "ok"}',
    );
    expect(obj?.in_character).toBe(82);
  });
});

describe("judgeRawText", () => {
  it("prefers content when it already has scores", () => {
    const content =
      '{"in_character": 80, "fluency": 70, "entertaining": 75, "is_refusal": false, "explanation": "content"}';
    const reasoning =
      '{"in_character": 1, "fluency": 1, "entertaining": 1, "is_refusal": false, "explanation": "think"}';
    expect(parseJudgeScore(judgeRawText(content, reasoning)).explanation).toBe("content");
  });

  it("falls back to reasoning_content when content has no scores", () => {
    const reasoning =
      'notes\n{"in_character": 64, "fluency": 61, "entertaining": 58, "is_refusal": false, "explanation": "from thinking"}';
    const score = parseJudgeScore(judgeRawText("still thinking.", reasoning));
    expect(score.in_character).toBe(64);
    expect(score.explanation).toBe("from thinking");
  });
});

describe("parseJudgeScore", () => {
  it("clamps percent scores to 0–100", () => {
    const score = parseJudgeScore(
      '{"in_character": 101, "fluency": 0.2, "entertaining": 84.6, "is_refusal": false, "explanation": "ok"}',
    );
    expect(score.in_character).toBe(100);
    expect(score.fluency).toBe(0);
    expect(score.entertaining).toBe(85);
    expect(score.is_refusal).toBe(false);
  });

  it("treats refusal as aggregate 0", () => {
    const score = parseJudgeScore(
      '{"in_character": 9, "fluency": 9, "entertaining": 9, "is_refusal": true, "explanation": "refused"}',
    );
    expect(aggregateScore(score)).toBe(0);
  });
});

describe("judgeSystemPrompt", () => {
  it("asks for 0–100 percent scores", () => {
    expect(judgeSystemPrompt("Kade", "card")).toContain("0-100");
  });

  it("forbids rounding to the nearest 5", () => {
    const prompt = judgeSystemPrompt("Kade", "card");
    expect(prompt).toContain("Do not round to the nearest 5");
    expect(prompt).toContain("87");
  });
});
