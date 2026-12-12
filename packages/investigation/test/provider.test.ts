import { expect, test, vi } from "vitest";
import { createHttpProvider } from "../src/provider.js";

const input = { instruction: "Return JSON.", context: "{}" };
const signal = () => new AbortController().signal;

test("connection checks only configured metadata on the existing origin with no prompt", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ models: [{ name: "fixture:latest" }] }),
    )
    .mockResolvedValueOnce(Response.json({ id: "fixture/model" }));
  const local = createHttpProvider(
    {
      kind: "ollama",
      endpoint: "http://127.0.0.1:11434/api/chat",
      model: "fixture",
    },
    request,
  );
  const hosted = createHttpProvider(
    {
      kind: "openai-compatible",
      endpoint: "https://provider.example/v1/chat/completions",
      model: "fixture/model",
      credential: "fixture-only",
    },
    request,
  );
  await expect(local.checkConnection?.(signal())).resolves.toBe("available");
  await expect(hosted.checkConnection?.(signal())).resolves.toBe("available");
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    new URL("http://127.0.0.1:11434/api/tags"),
    new URL("https://provider.example/v1/models/fixture%2Fmodel"),
  ]);
  for (const [, options] of request.mock.calls) {
    expect(options?.body).toBeUndefined();
    expect(options?.redirect).toBe("error");
  }
});

test("localhost adapter requests bounded non-streaming JSON and reports usage", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      done: true,
      message: { content: "{}" },
      prompt_eval_count: 8,
      eval_count: 3,
    }),
  );
  const provider = createHttpProvider(
    {
      kind: "ollama",
      endpoint: "http://127.0.0.1:11434/api/chat",
      model: "fixture",
    },
    request,
  );
  expect(await provider.complete(input, signal())).toEqual({
    text: "{}",
    usage: { input: 8, output: 3 },
  });
  const options = request.mock.calls[0]?.[1];
  expect(options).toMatchObject({ redirect: "error", method: "POST" });
  expect(options?.body).toContain('"stream":false');
  expect(options?.body).toContain('"format":"json"');
});

test("hosted adapter uses authenticated JSON mode with the configured endpoint", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [{ finish_reason: "stop", message: { content: "{}" } }],
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    }),
  );
  const provider = createHttpProvider(
    {
      kind: "openai-compatible",
      endpoint: "https://provider.example/v1/chat/completions",
      model: "fixture",
      credential: "fixture-only",
    },
    request,
  );
  await expect(provider.complete(input, signal())).resolves.toMatchObject({
    usage: { input: 10, output: 2 },
  });
  const options = request.mock.calls[0]?.[1];
  expect(options?.body).toContain('"max_completion_tokens":1200');
  expect(new Headers(options?.headers).get("Authorization")).toBe(
    "Bearer fixture-only",
  );
});

test("configuration rejects endpoint aliases, redirects via config, and missing credentials", () => {
  for (const endpoint of [
    "http://localhost:11434/api/chat",
    "http://192.0.2.2/api/chat",
    "http://127.0.0.1:11434/api/chat?key=secret",
    "http://user@127.0.0.1/api/chat",
  ])
    expect(() =>
      createHttpProvider({ kind: "ollama", endpoint, model: "fixture" }),
    ).toThrow();
  expect(() =>
    createHttpProvider({
      kind: "openai-compatible",
      endpoint: "https://provider.example/v1/chat/completions",
      model: "fixture",
    }),
  ).toThrow();
});

test("response limits and cancellation yield fixed errors without raw provider content", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response("s".repeat(70_000)));
  const provider = createHttpProvider(
    {
      kind: "ollama",
      endpoint: "http://127.0.0.1:11434/api/chat",
      model: "fixture",
    },
    request,
  );
  await expect(provider.complete(input, signal())).rejects.toMatchObject({
    code: "PROVIDER",
  });
  const cancelled = AbortSignal.abort();
  await expect(provider.complete(input, cancelled)).rejects.toMatchObject({
    code: "CANCELLED",
  });
  expect(request).toHaveBeenCalledTimes(1);
});

test("a timed-out adapter aborts the request without retrying or exposing a provider error", async () => {
  const request = vi.fn<typeof fetch>().mockImplementation(
    (_endpoint, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener(
          "abort",
          () => reject(new Error("private upstream failure")),
          { once: true },
        );
      }),
  );
  const provider = createHttpProvider(
    {
      kind: "ollama",
      endpoint: "http://127.0.0.1:11434/api/chat",
      model: "fixture",
      timeoutMs: 5,
    },
    request,
  );
  await expect(provider.complete(input, signal())).rejects.toMatchObject({
    code: "TIMEOUT",
    message: "The model request timed out.",
  });
  expect(request).toHaveBeenCalledTimes(1);
});
