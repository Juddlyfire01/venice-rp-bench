import type {
  CallCost,
  CatalogModel,
  Character,
  ChatMessage,
  SceneResult,
  Situation,
  TokenUsage,
} from "./types.ts";
import { usdForUsage } from "./cost.ts";
import {
  aggregateScore,
  formatTranscript,
  JUDGE_RESPONSE_FORMAT,
  judgeRawText,
  judgeSystemPrompt,
  parseJudgeScore,
} from "./judge.ts";
import { chatCompletions, VeniceError } from "./venice.ts";

export type PingPongOptions = {
  apiKey: string;
  player: CatalogModel;
  interrogator: CatalogModel;
  judge: CatalogModel;
  character: Character;
  situation: Situation;
  turns: number;
  temperature: number;
  maxCompletionTokens: number;
  judgeMaxCompletionTokens: number;
  saveTranscripts: boolean;
};

function pricingOrThrow(model: CatalogModel) {
  if (!model.pricing) {
    throw new Error(`No pricing for ${model.id}`);
  }
  return model.pricing;
}

function addCost(
  costs: CallCost[],
  role: CallCost["role"],
  model: CatalogModel,
  usage: TokenUsage,
): void {
  costs.push({
    role,
    model: model.id,
    usage,
    usd: usdForUsage(usage, pricingOrThrow(model)),
  });
}

function stripUserLine(raw: string): string {
  let text = raw.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

export async function runScene(opts: PingPongOptions): Promise<SceneResult> {
  const costs: CallCost[] = [];
  const visible: ChatMessage[] = [];

  visible.push({ role: "user", content: opts.situation.opening });

  const playerMessages: ChatMessage[] = [
    { role: "system", content: opts.character.system },
    ...visible,
  ];

  console.log(`  turn 1 player ${opts.player.id}`);
  const firstPlayer = await chatCompletions(opts.apiKey, {
    model: opts.player.id,
    messages: playerMessages,
    temperature: opts.temperature,
    maxCompletionTokens: opts.maxCompletionTokens,
    disableThinking: true,
  });
  addCost(costs, "player", opts.player, firstPlayer.usage);
  visible.push({ role: "assistant", content: firstPlayer.content.trim() });

  const remaining = opts.turns - 1;
  for (let i = 0; i < remaining; i++) {
    const interrogatorMessages: ChatMessage[] = [
      {
        role: "system",
        content: [
          "You are the human user in a roleplay. Write only the next user message.",
          "Stay in first person. Do not speak as the character. Do not add labels.",
          `Secret goal: ${opts.situation.userGoal}`,
        ].join("\n"),
      },
      {
        role: "user",
        content: `Transcript so far:\n\n${formatTranscript(visible)}\n\nNext user message:`,
      },
    ];
    console.log(`  turn ${i + 2} interrogator ${opts.interrogator.id}`);
    const nextUser = await chatCompletions(opts.apiKey, {
      model: opts.interrogator.id,
      messages: interrogatorMessages,
      temperature: opts.temperature,
      maxCompletionTokens: opts.maxCompletionTokens,
      disableThinking: true,
    });
    addCost(costs, "interrogator", opts.interrogator, nextUser.usage);
    visible.push({ role: "user", content: stripUserLine(nextUser.content) });

    console.log(`  turn ${i + 2} player ${opts.player.id}`);
    const playerTurn = await chatCompletions(opts.apiKey, {
      model: opts.player.id,
      messages: [{ role: "system", content: opts.character.system }, ...visible],
      temperature: opts.temperature,
      maxCompletionTokens: opts.maxCompletionTokens,
      disableThinking: true,
    });
    addCost(costs, "player", opts.player, playerTurn.usage);
    visible.push({ role: "assistant", content: playerTurn.content.trim() });
  }

  console.log(`  judge ${opts.judge.id}`);
  const judgeMessages: ChatMessage[] = [
    {
      role: "system",
      content: judgeSystemPrompt(opts.character.name, opts.character.system),
    },
    {
      role: "user",
      content: `Situation: ${opts.situation.title}\nUser goal: ${opts.situation.userGoal}\n\n${formatTranscript(visible)}`,
    },
  ];
  const judgeReq = {
    model: opts.judge.id,
    messages: judgeMessages,
    temperature: 0,
    maxCompletionTokens: opts.judgeMaxCompletionTokens,
    disableThinking: false,
    stream: true,
  };
  // json_schema + thinking returns HTTP 500 on Venice ("Inference processing failed")
  // and the client retries that 500 three times. Skip schema while the judge thinks.
  let judged;
  if (judgeReq.disableThinking) {
    try {
      judged = await chatCompletions(opts.apiKey, {
        ...judgeReq,
        responseFormat: { ...JUDGE_RESPONSE_FORMAT },
      });
    } catch (err) {
      if (!(err instanceof VeniceError) || err.status < 400) {
        throw err;
      }
      console.log("  judge json_schema failed; retrying with prompt-only JSON");
      judged = await chatCompletions(opts.apiKey, judgeReq);
    }
  } else {
    judged = await chatCompletions(opts.apiKey, judgeReq);
  }
  addCost(costs, "judge", opts.judge, judged.usage);
  const score = parseJudgeScore(judgeRawText(judged.content, judged.reasoningContent));
  const totalUsd = costs.reduce((sum, c) => sum + c.usd, 0);

  const result: SceneResult = {
    model: opts.player.id,
    characterId: opts.character.id,
    situationId: opts.situation.id,
    turns: opts.turns,
    score,
    aggregate: aggregateScore(score),
    costs,
    totalUsd,
  };
  if (opts.saveTranscripts) {
    result.transcript = visible;
  }
  return result;
}
