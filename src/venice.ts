import type { ChatMessage, TokenUsage } from "./types.ts";

const BASE = "https://api.venice.ai/api/v1";

export class VeniceError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string) {
    super(`Venice HTTP ${status}${body ? `: ${body}` : ""}`);
    this.status = status;
    this.body = body;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function veniceFetch(
  apiKey: string,
  path: string,
  init: RequestInit,
): Promise<Response> {
  const url = `${BASE}${path}`;
  let last: Response | undefined;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        ...(init.headers ?? {}),
      },
    });
    last = res;
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After") ?? "2");
      const waitMs = Math.max(1, Number.isFinite(retryAfter) ? retryAfter : 2) * 1000;
      await sleep(waitMs * (attempt + 1));
      continue;
    }
    if (res.status >= 500) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    return res;
  }
  if (!last) {
    throw new Error("Venice request failed before a response");
  }
  return last;
}

export async function listTextModels(apiKey: string): Promise<unknown> {
  const res = await veniceFetch(apiKey, "/models?type=text", { method: "GET" });
  const text = await res.text();
  if (!res.ok) {
    throw new VeniceError(res.status, text.slice(0, 500));
  }
  return JSON.parse(text) as unknown;
}

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  maxCompletionTokens: number;
  disableThinking: boolean;
  responseFormat?: Record<string, unknown>;
};

export type ChatResult = {
  content: string;
  usage: TokenUsage;
};

export async function chatCompletions(apiKey: string, req: ChatRequest): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: req.model,
    messages: req.messages,
    temperature: req.temperature,
    max_completion_tokens: req.maxCompletionTokens,
    venice_parameters: {
      include_venice_system_prompt: false,
      enable_web_search: "off",
      disable_thinking: req.disableThinking,
    },
  };
  if (req.responseFormat) {
    body.response_format = req.responseFormat;
  }

  const res = await veniceFetch(apiKey, "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new VeniceError(res.status, text.slice(0, 500));
  }

  const json = JSON.parse(text) as {
    choices?: { message?: { content?: unknown } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = stringifyContent(json.choices?.[0]?.message?.content);
  const usage: TokenUsage = {
    promptTokens: json.usage?.prompt_tokens ?? 0,
    completionTokens: json.usage?.completion_tokens ?? 0,
  };
  return { content, usage };
}

function stringifyContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        if (part && typeof part === "object" && "text" in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === "string" ? text : "";
        }
        return "";
      })
      .join("");
  }
  return "";
}
