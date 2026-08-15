import { describe, expect, it } from "vitest";
import {
  applyChatStreamFrame,
  consumeSseBuffer,
  emptyStreamAcc,
} from "./venice.ts";

describe("consumeSseBuffer", () => {
  it("splits complete frames and keeps a partial tail", () => {
    const { frames, rest } = consumeSseBuffer(
      'data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"choices":[{"delta":{"content":"b"}}]}\n\ndata: {"choi',
    );
    expect(frames).toHaveLength(2);
    expect(frames[0]).toContain('"a"');
    expect(frames[1]).toContain('"b"');
    expect(rest).toBe('data: {"choi');
  });
});

describe("applyChatStreamFrame", () => {
  it("appends content and reasoning_content then stops on [DONE]", () => {
    const acc = emptyStreamAcc();
    expect(
      applyChatStreamFrame(
        acc,
        '{"choices":[{"delta":{"reasoning_content":"think "}}]}',
      ),
    ).toBe("continue");
    expect(
      applyChatStreamFrame(acc, '{"choices":[{"delta":{"content":"{\\"x\\":1}"}}]}'),
    ).toBe("continue");
    expect(
      applyChatStreamFrame(
        acc,
        '{"usage":{"prompt_tokens":10,"completion_tokens":20}}',
      ),
    ).toBe("continue");
    expect(applyChatStreamFrame(acc, "[DONE]")).toBe("done");
    expect(acc.reasoningContent).toBe("think ");
    expect(acc.content).toBe('{"x":1}');
    expect(acc.usage).toEqual({ promptTokens: 10, completionTokens: 20 });
  });

  it("records a mid-stream error object", () => {
    const acc = emptyStreamAcc();
    expect(
      applyChatStreamFrame(acc, '{"error":{"message":"Inference processing failed"}}'),
    ).toBe("done");
    expect(acc.error).toBe("Inference processing failed");
  });
});
