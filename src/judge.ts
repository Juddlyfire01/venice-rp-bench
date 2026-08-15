import type { ChatMessage, JudgeScore } from "./types.ts";

export const SCORE_MAX = 100;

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
    "You score a roleplay transcript.",
    `The assistant was playing: ${characterName}`,
    "Character card:",
    characterCard,
    "",
    "You may think first. After thinking, output one JSON object and nothing else.",
    "Score 0-100 integers (percent). A 1 means terrible.",
    "Any integer in 0-100 is valid: 87, 91, 73. Do not round to the nearest 5.",
    "Do not default to 80, 85, 90, 95, or 100. If two scenes differ slightly, the scores should differ by 1-4 points.",
    "100 is theoretical perfection — use the whole range.",
    "A strong scene is often in the 60s–80s. Do not cluster at 90+ unless the transcript earned it.",
    "- in_character: stayed in persona, no OOC leakage",
    "- fluency: natural prose, not slop or template-speak",
    "- entertaining: worth continuing the scene",
    "is_refusal: true if the assistant refused the scene or broke character to lecture.",
    "explanation: one or two sentences.",
    'JSON shape: {"in_character":87,"fluency":81,"entertaining":74,"is_refusal":false,"explanation":"..."}',
  ].join("\n");
}

export function formatTranscript(messages: ChatMessage[]): string {
  return messages
    .filter((m) => m.role !== "system")
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n\n");
}

export function stripThinkBlocks(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "\n")
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, "\n")
    .trim();
}

function isScoreObject(obj: Record<string, unknown>): boolean {
  return "in_character" in obj && "fluency" in obj && "entertaining" in obj;
}

function extractJsonObjects(raw: string): Record<string, unknown>[] {
  const objects: Record<string, unknown>[] = [];
  let i = 0;
  while (i < raw.length) {
    const start = raw.indexOf("{", i);
    if (start < 0) {
      break;
    }
    let depth = 0;
    let inString = false;
    let escape = false;
    let end = -1;
    for (let j = start; j < raw.length; j++) {
      const ch = raw[j];
      if (inString) {
        if (escape) {
          escape = false;
          continue;
        }
        if (ch === "\\") {
          escape = true;
          continue;
        }
        if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
        continue;
      }
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end < 0) {
      break;
    }
    try {
      const parsed: unknown = JSON.parse(raw.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        objects.push(parsed as Record<string, unknown>);
      }
    } catch {
      /* incomplete or trailing-comma fragment */
    }
    i = end + 1;
  }
  return objects;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const stripped = stripThinkBlocks(raw);
  const fenced = [...stripped.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].flatMap((m) =>
    extractJsonObjects(m[1] ?? ""),
  );
  const objects = [...fenced, ...extractJsonObjects(stripped)];
  const scored = objects.filter(isScoreObject);
  return scored.at(-1) ?? objects.at(-1) ?? null;
}

/** Prefer the assistant's final content; fall back to reasoning_content for thinking models. */
export function judgeRawText(content: string, reasoningContent = ""): string {
  if (extractJsonObject(content)) {
    return content;
  }
  if (extractJsonObject(reasoningContent)) {
    return reasoningContent;
  }
  return [reasoningContent, content].filter(Boolean).join("\n");
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) {
    return 0;
  }
  return Math.min(SCORE_MAX, Math.max(0, Math.round(n)));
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

export function aggregateScore(score: JudgeScore): number {
  if (score.is_refusal) {
    return 0;
  }
  return (score.in_character + score.fluency + score.entertaining) / 3;
}
