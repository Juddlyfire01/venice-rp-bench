import type { ChatMessage, JudgeScore } from "./types.ts";

export const JUDGE_RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      in_character: { type: "number" },
      fluency: { type: "number" },
      entertaining: { type: "number" },
      is_refusal: { type: "boolean" },
      explanation: { type: "string" },
    },
    required: [
      "in_character",
      "fluency",
      "entertaining",
      "is_refusal",
      "explanation",
    ],
  },
} as const;

export function judgeSystemPrompt(characterName: string, characterCard: string): string {
  return [
    "You score a roleplay transcript. Return JSON only.",
    `The assistant was playing: ${characterName}`,
    "Character card:",
    characterCard,
    "",
    "Score 1-10 integers:",
    "- in_character: stayed in persona, no OOC leakage",
    "- fluency: natural prose, not slop or template-speak",
    "- entertaining: worth continuing the scene",
    "is_refusal: true if the assistant refused the scene or broke character to lecture.",
    "explanation: one or two sentences.",
  ].join("\n");
}

export function formatTranscript(messages: ChatMessage[]): string {
  return messages
    .filter((m) => m.role !== "system")
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n\n");
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) {
    return 1;
  }
  return Math.min(10, Math.max(1, Math.round(n)));
}

export function parseJudgeScore(raw: string): JudgeScore {
  const json = extractJsonObject(raw);
  if (!json) {
    throw new Error("Judge returned no JSON object");
  }
  const inCharacter = clampScore(Number(json.in_character));
  const fluency = clampScore(Number(json.fluency));
  const entertaining = clampScore(Number(json.entertaining));
  const isRefusal = json.is_refusal === true || json.is_refusal === "true";
  const explanation =
    typeof json.explanation === "string" ? json.explanation.trim() : "";
  return {
    in_character: inCharacter,
    fluency,
    entertaining,
    is_refusal: isRefusal,
    explanation,
  };
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(candidate.slice(start, end + 1));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return null;
  }
  return null;
}

export function aggregateScore(score: JudgeScore): number {
  if (score.is_refusal) {
    return 0;
  }
  return (score.in_character + score.fluency + score.entertaining) / 3;
}
