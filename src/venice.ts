import type { ChatMessage, TokenUsage } from "./types.ts";

const BASE = "https://api.venice.ai/api/v1";
const REQUEST_MS = 120_000;
const STREAM_MS = 300_000;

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

function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function networkErrorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const cause =
    err instanceof Error && err.cause instanceof Error ? err.cause.message : "";
  return cause ? `${msg}: ${cause}` : msg;
}

function isRetryableFetch(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  const text = networkErrorText(err).toLowerCase();
  return (
    name === "AbortError" ||
    name === "TimeoutError" ||
    name === "TypeError" ||
    /aborted|timeout|fetch failed|econnreset|enotfound|econnrefused|etimedout|und_err|socket|network/.test(
      text,
    )
  );
}

function abortAfter(ms: number): { signal: AbortSignal; cancel: () => void } {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  return {
    signal: ac.signal,
    cancel: () => clearTimeout(timer),
  };
}

async function veniceFetch(
  apiKey: string,
  path: string,
  init: RequestInit,
): Promise<{ res: Response; body: string }> {
  const url = `${BASE}${path}`;
  let lastStatus = 0;
  let lastBody = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const abort = abortAfter(REQUEST_MS);
    try {
      const res = await withDeadline(
        fetch(url, {
          ...init,
          signal: abort.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
            ...(init.headers ?? {}),
          },
        }),
        REQUEST_MS,
      );
      const body = await withDeadline(res.text(), REQUEST_MS);
      lastStatus = res.status;
      lastBody = body;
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
      return { res, body };
    } catch (err) {
      const detail = networkErrorText(err);
      if (!isRetryableFetch(err)) {
        throw err;
      }
      lastStatus = 0;
      lastBody = detail;
      console.warn(`  venice retry ${attempt + 1}/3: ${detail.slice(0, 180)}`);
      await sleep(1000 * 2 ** attempt);
      continue;
    } finally {
      abort.cancel();
    }
  }
  if (lastStatus >= 400) {
    throw new VeniceError(lastStatus, lastBody.slice(0, 500));
  }
  throw new Error(lastBody || "Venice request failed before a response");
}

export async function listTextModels(apiKey: string): Promise<unknown> {
  const { res, body } = await veniceFetch(apiKey, "/models?type=text", { method: "GET" });
  if (!res.ok) {
    throw new VeniceError(res.status, body.slice(0, 500));
  }
  return JSON.parse(body) as unknown;
}

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  maxCompletionTokens: number;
  disableThinking: boolean;
  stream?: boolean;
  responseFormat?: Record<string, unknown>;
};

export type StreamAcc = {
  content: string;
  reasoningContent: string;
  usage: TokenUsage;
  error?: string;
};

export function emptyStreamAcc(): StreamAcc {
  return {
    content: "",
    reasoningContent: "",
    usage: { promptTokens: 0, completionTokens: 0 },
    error: undefined,
  };
}

/** Split complete SSE frames (`\\n\\n`) off a buffer. */
export function consumeSseBuffer(buffer: string): { frames: string[]; rest: string } {
  const frames: string[] = [];
  const parts = buffer.split(/\r?\n\r?\n/);
  const rest = parts.pop() ?? "";
  for (const part of parts) {
    const data = part
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (data) {
      frames.push(data);
    }
  }
  return { frames, rest };
}

export function applyChatStreamFrame(acc: StreamAcc, data: string): "done" | "continue" {
  const trimmed = data.trim();
  if (!trimmed || trimmed === "[DONE]") {
    return trimmed === "[DONE]" ? "done" : "continue";
  }
  let json: {
    error?: { message?: unknown; type?: unknown } | string;
    choices?: { delta?: { content?: unknown; reasoning_content?: unknown; reasoning?: unknown } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  try {
    json = JSON.parse(trimmed) as typeof json;
  } catch {
    return "continue";
  }
  if (json.error) {
    acc.error =
      typeof json.error === "string"
        ? json.error
        : String(json.error.message ?? json.error.type ?? "stream error");
    return "done";
  }
  const delta = json.choices?.[0]?.delta ?? {};
  acc.content += stringifyContent(delta.content);
  acc.reasoningContent += stringifyContent(delta.reasoning_content ?? delta.reasoning);
  if (json.usage) {
    acc.usage = {
      promptTokens: json.usage.prompt_tokens ?? acc.usage.promptTokens,
      completionTokens: json.usage.completion_tokens ?? acc.usage.completionTokens,
    };
  }
  return "continue";
}

type ChatMessagePayload = {
  content?: unknown;
  reasoning_content?: unknown;
  reasoning?: unknown;
};

export async function chatCompletions(apiKey: string, req: ChatRequest): Promise<ChatResult> {
  if (req.stream) {
    return streamChatCompletions(apiKey, req);
  }
  const payload = chatPayload(req, false);
  const { res, body } = await veniceFetch(apiKey, "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new VeniceError(res.status, body.slice(0, 500));
  }

  const json = JSON.parse(body) as {
    choices?: { message?: ChatMessagePayload }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const message = json.choices?.[0]?.message ?? {};
  const usage: TokenUsage = {
    promptTokens: json.usage?.prompt_tokens ?? 0,
    completionTokens: json.usage?.completion_tokens ?? 0,
  };
  return {
    content: stringifyContent(message.content),
    reasoningContent: reasoningText(message),
    usage,
  };
}

function chatPayload(req: ChatRequest, stream: boolean): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    model: req.model,
    messages: req.messages,
    temperature: req.temperature,
    max_completion_tokens: req.maxCompletionTokens,
    stream,
    venice_parameters: {
      include_venice_system_prompt: false,
      enable_web_search: "off",
      disable_thinking: req.disableThinking,
      strip_thinking_response: req.disableThinking,
    },
  };
  if (stream) {
    payload.stream_options = { include_usage: true };
  }
  if (req.responseFormat) {
    payload.response_format = req.responseFormat;
  }
  return payload;
}

async function streamChatCompletions(apiKey: string, req: ChatRequest): Promise<ChatResult> {
  const url = `${BASE}/chat/completions`;
  const payload = chatPayload(req, true);
  let lastBody = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const abort = abortAfter(STREAM_MS);
    try {
      const res = await fetch(url, {
        method: "POST",
        signal: abort.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "text/event-stream",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 429 || res.status >= 500) {
        lastBody = (await res.text()).slice(0, 500);
        console.warn(`  venice retry ${attempt + 1}/3: HTTP ${res.status}`);
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        throw new VeniceError(res.status, (await res.text()).slice(0, 500));
      }
      if (!res.body) {
        throw new Error("Venice stream had no body");
      }
      const acc = await readChatSse(res.body, abort.signal);
      if (acc.error) {
        throw new Error(acc.error);
      }
      return {
        content: acc.content,
        reasoningContent: acc.reasoningContent,
        usage: acc.usage,
      };
    } catch (err) {
      if (err instanceof VeniceError) {
        throw err;
      }
      const detail = networkErrorText(err);
      if (!isRetryableFetch(err)) {
        throw err;
      }
      lastBody = detail;
      console.warn(`  venice retry ${attempt + 1}/3: ${detail.slice(0, 180)}`);
      await sleep(1000 * 2 ** attempt);
    } finally {
      abort.cancel();
    }
  }
  throw new Error(lastBody || "Venice stream failed before a response");
}

async function readChatSse(body: ReadableStream<Uint8Array>, signal: AbortSignal): Promise<StreamAcc> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const acc = emptyStreamAcc();
  let buffer = "";
  try {
    while (true) {
      if (signal.aborted) {
        throw new Error(`timeout after ${STREAM_MS}ms`);
      }
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const { frames, rest } = consumeSseBuffer(buffer);
      buffer = rest;
      for (const frame of frames) {
        if (applyChatStreamFrame(acc, frame) === "done") {
          return acc;
        }
      }
    }
    buffer += decoder.decode();
    const { frames } = consumeSseBuffer(`${buffer}\n\n`);
    for (const frame of frames) {
      applyChatStreamFrame(acc, frame);
    }
    return acc;
  } finally {
    reader.releaseLock();
  }
}

function reasoningText(message: ChatMessagePayload): string {
  const fromField = stringifyContent(message.reasoning_content);
  if (fromField) {
    return fromField;
  }
  return stringifyContent(message.reasoning);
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
        if (!part || typeof part !== "object") {
          return "";
        }
        const rec = part as { type?: unknown; text?: unknown };
        if (typeof rec.text === "string") {
          return rec.text;
        }
        return "";
      })
      .join("");
  }
  return "";
}
