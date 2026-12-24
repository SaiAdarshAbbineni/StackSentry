import { expect, test, vi } from "vitest";
import { createHttpProvider } from "../src/provider.js";

test("local streaming requires a complete bounded answer and retries only the transient metadata check", async () => {
  const frame =
    'data: {"choices":[{"delta":{"content":"{}"},"finish_reason":"stop"}]}\n\n';
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ data: [{ id: "fixture" }] }))
    .mockResolvedValueOnce(new Response(frame + "data: [DONE]\n\n"))
    .mockResolvedValueOnce(new Response(frame));
  const options = {
    kind: "llama.cpp",
    model: "fixture",
    endpoint: "http://127.0.0.1:19431/v1/chat/completions",
  } as const;
  expect(() =>
    createHttpProvider({
      ...options,
      endpoint: "http://example.com/v1/chat/completions",
    }),
  ).toThrow();
  const model = createHttpProvider(options, request);
  await expect(model.checkConnection?.(signal())).resolves.toBe("available");
  await expect(model.complete(input, signal())).resolves.toEqual({
    text: "{}",
  });
  await expect(model.complete(input, signal())).rejects.toMatchObject({
    code: "PROVIDER",
  });
  expect(request).toHaveBeenCalledTimes(4);
});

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

test("provider access and rate-limit errors give actionable guidance without upstream text", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response("private auth reason", { status: 401 }))
    .mockResolvedValueOnce(
      new Response("private quota details", { status: 429 }),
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
  await expect(provider.checkConnection?.(signal())).rejects.toMatchObject({
    code: "PROVIDER",
    message:
      "The provider denied access. Check the server-side credential and model permissions.",
  });
  await expect(provider.complete(input, signal())).rejects.toMatchObject({
    code: "PROVIDER",
    message:
      "The provider rate or quota limit was reached. Check provider limits before retrying.",
  });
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

test("a local failure claim preserves the actual generated status for downstream citation checks", async () => {
  const content = JSON.stringify({
    status: "answered",
    observation: {
      httpStatus: "429",
      text: "A request was rate limited.",
      citations: ["R1"],
    },
    limitation: { text: "One sample only.", citations: ["R1"] },
  });
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(
      "data: " +
        JSON.stringify({
          choices: [{ delta: { content }, finish_reason: "stop" }],
          timings: { prompt_ms: 25, predicted_ms: 50 },
        }) +
        "\n\ndata: [DONE]\n\n",
    ),
  );
  const provider = createHttpProvider(
    {
      kind: "llama.cpp",
      model: "fixture",
      endpoint: "http://127.0.0.1:19431/v1/chat/completions",
    },
    request,
  );
  const result = await provider.complete(
    {
      ...input,
      context: JSON.stringify({
        question: "What failed?",
        rows: [
          {
            handle: "R1",
            kind: "session-aggregate",
            failureSummary: "One failure",
            sampleStatus: 429,
          },
        ],
      }),
    },
    signal(),
  );
  expect(result.text).toContain("HTTP 429. A request was rate limited.");
  expect(result.timings).toMatchObject({ promptMs: 25, generationMs: 50 });
});

test.each(["metrics", "relationship"])(
  "reject invented runtime %s for a real citation",
  async (kind) => {
    const content = JSON.stringify({
      status: "answered",
      [kind]: {
        text: "Observed",
        citations: ["R1"],
        requests: 21,
        ...(kind === "metrics"
          ? { errors: 1, percent: 90 }
          : { from: 1, to: 2, state: "runtime-only" }),
      },
      limitation: { text: "Sample only.", citations: ["R1"] },
    });
    const request = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        "data: " +
          JSON.stringify({
            choices: [{ delta: { content }, finish_reason: "stop" }],
          }) +
          "\n\ndata: [DONE]\n\n",
      ),
    );
    const provider = createHttpProvider(
      {
        kind: "llama.cpp",
        model: "fixture",
        endpoint: "http://127.0.0.1:19431/v1/chat/completions",
      },
      request,
    );
    await expect(
      provider.complete(
        {
          ...input,
          context: JSON.stringify({
            question:
              kind === "metrics" ? "What percentage?" : "Which relationship?",
            rows: [
              {
                handle: "R1",
                kind: "session-aggregate",
                requests: 21,
                errors: 1,
                errorPercent: 4.76,
                from: 1,
                to: 2,
                state: "correlated",
              },
            ],
          }),
        },
        signal(),
      ),
    ).rejects.toThrow();
  },
);
