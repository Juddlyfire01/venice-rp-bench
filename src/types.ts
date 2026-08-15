export type ChatRole = "system" | "user" | "assistant";

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type ModelPricing = {
  inputUsd: number;
  outputUsd: number;
};

export type CatalogModel = {
  id: string;
  name: string;
  offline: boolean;
  beta: boolean;
  privacy: string;
  supportsReasoning: boolean;
  supportsResponseSchema: boolean;
  pricing: ModelPricing | null;
  blendedUsd: number | null;
};

export type BenchConfig = {
  turns: number;
  temperature: number;
  maxCompletionTokens: number;
  judgeMaxCompletionTokens: number;
  interrogator: string;
  judge: string;
  blendedInputWeight: number;
  blendedOutputWeight: number;
};

export type Character = {
  id: string;
  name: string;
  system: string;
};

export type Situation = {
  id: string;
  title: string;
  userGoal: string;
  opening: string;
};

export type TokenUsage = {
  promptTokens: number;
  completionTokens: number;
};

export type JudgeScore = {
  in_character: number;
  fluency: number;
  entertaining: number;
  is_refusal: boolean;
  explanation: string;
};

export type CallCost = {
  role: "player" | "interrogator" | "judge";
  model: string;
  usage: TokenUsage;
  usd: number;
};

export type SceneResult = {
  model: string;
  characterId: string;
  situationId: string;
  turns: number;
  score: JudgeScore;
  aggregate: number;
  costs: CallCost[];
  totalUsd: number;
  transcript?: ChatMessage[];
};
