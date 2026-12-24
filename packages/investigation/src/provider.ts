export type ProviderKind =
  "mock" | "llama.cpp" | "ollama" | "openai-compatible";

export interface ProviderInput {
  instruction: string;
  context: string;
}

export interface ProviderOutput {
  timings?: {
    firstContentMs?: number;
    promptMs?: number;
    generationMs?: number;
  };
  text: string;
  usage?: { input: number; output: number };
}

export interface InvestigationProvider {
  readonly kind: ProviderKind;
  readonly processing: "mock" | "local" | "external";
  readonly model: string;
  readonly destination?: string;
  readonly mode: "fixture" | "json";
  readonly tools?: true;
  checkConnection?(
    signal: AbortSignal,
  ): Promise<"available" | "model-not-found">;
  complete(input: ProviderInput, signal: AbortSignal): Promise<ProviderOutput>;
}

export class InvestigationError extends Error {
  constructor(
    readonly code:
      | "INVALID"
      | "UNAVAILABLE"
      | "PROVIDER"
      | "TIMEOUT"
      | "CANCELLED"
      | "RESPONSE"
      | "DISCLOSURE"
      | "CAPACITY",
    message: string,
  ) {
    super(message);
    this.name = "InvestigationError";
  }
}

export function record(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return;
  return value as Record<string, unknown>;
}

function providerFailure(): InvestigationError {
  return new InvestigationError(
    "PROVIDER",
    "The provider did not return a complete JSON chat response. Check model compatibility and retry.",
  );
}

function providerStatus(status: number, metadata: boolean): InvestigationError {
  const message =
    status === 401 || status === 403
      ? "The provider denied access. Check the server-side credential and model permissions."
      : status === 429
        ? "The provider rate or quota limit was reached. Check provider limits before retrying."
        : status === 404
          ? "The provider could not find the configured chat endpoint or model."
          : status >= 500
            ? "The provider is unavailable. Check that it is running and retry."
            : metadata
              ? "The provider rejected the model metadata request. Check endpoint compatibility."
              : "The provider rejected the chat request. Check support for JSON chat completions.";
  return new InvestigationError("PROVIDER", message);
}

export function createMockProvider(
  respond: InvestigationProvider["complete"],
  tools = false,
): InvestigationProvider {
  return {
    kind: "mock",
    processing: "mock",
    model: "fixture",
    mode: "fixture",
    ...(tools ? { tools: true } : {}),
    complete: respond,
  };
}

export interface HttpProviderOptions {
  kind: Exclude<ProviderKind, "mock">;
  endpoint: string;
  model: string;
  credential?: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
}

function endpointFrom(options: HttpProviderOptions): URL {
  try {
    const url = new URL(options.endpoint);
    const local = options.kind !== "openai-compatible";
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (local
        ? !["http:", "https:"].includes(url.protocol) ||
          !["127.0.0.1", "[::1]"].includes(url.hostname) ||
          url.pathname !==
            (options.kind === "ollama" ? "/api/chat" : "/v1/chat/completions")
        : url.protocol !== "https:" ||
          !url.pathname.endsWith("/chat/completions"))
    )
      throw new Error();
    return url;
  } catch {
    throw new InvestigationError(
      "INVALID",
      "Invalid model endpoint configuration.",
    );
  }
}

async function readResponse(
  response: Response,
  streaming = false,
  started = performance.now(),
  timings: NonNullable<ProviderOutput["timings"]> = {},
): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw providerFailure();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let result = "";
  let bytes = 0;
  try {
    for (;;) {
      const chunk: unknown = await reader.read();
      const resultChunk = record(chunk);
      if (resultChunk?.done === true) {
        result += decoder.decode();
        if (!streaming) return JSON.parse(result) as unknown;
        return decodeStream(result, timings);
      }
      const value = resultChunk?.value;
      if (!(value instanceof Uint8Array)) throw providerFailure();
      bytes += value.byteLength;
      if (bytes > 64 * 1024) throw providerFailure();
      result += decoder.decode(value, { stream: true });
      if (
        streaming &&
        timings.firstContentMs === undefined &&
        /"content"\s*:\s*"[^"]/u.test(result)
      )
        timings.firstContentMs = performance.now() - started;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// Buffer bounded SSE frames until a stop marker. No unvalidated text is
// forwarded to a client or to another tool.
function decodeStream(
  data: string,
  timings: NonNullable<ProviderOutput["timings"]>,
) {
  let content = "";
  let stopped = false;
  let usage: unknown;
  for (const line of data.split(/\r?\n/u)) {
    if (!line || line.startsWith(":")) continue;
    if (!line.startsWith("data:")) throw providerFailure();
    const payload = line.slice(5).trim();
    if (payload === "[DONE]") {
      if (!stopped) throw providerFailure();
      return {
        choices: [{ finish_reason: "stop", message: { content } }],
        usage,
      };
    }
    const frame = record(JSON.parse(payload) as unknown);
    if (!Array.isArray(frame?.choices)) throw providerFailure();
    const stats = record(frame.timings);
    for (const [key, n] of [
      ["promptMs", stats?.prompt_ms],
      ["generationMs", stats?.predicted_ms],
    ] as const)
      if (typeof n === "number" && Number.isFinite(n) && n >= 0)
        timings[key] = n;
    if (frame.usage) usage = frame.usage;
    if (!frame.choices.length) continue;
    const choice = record((frame.choices as unknown[])[0]);
    const delta = record(choice?.delta);
    if (stopped || !delta || delta.refusal || delta.tool_calls)
      throw providerFailure();
    if (typeof delta.content === "string") content += delta.content;
    if (choice?.finish_reason === "stop") stopped = true;
    else if (choice?.finish_reason) throw providerFailure();
  }
  throw providerFailure();
}

function tokens(input: unknown, output: unknown): ProviderOutput["usage"] {
  if (
    typeof input !== "number" ||
    typeof output !== "number" ||
    !Number.isSafeInteger(input) ||
    !Number.isSafeInteger(output) ||
    input < 0 ||
    output < 0
  )
    return;
  return { input, output };
}

// Constrain local decoding to the current evidence handles. The common
// validator still checks every response and resolves all tool arguments.
function responseParts(data: Record<string, unknown> | undefined) {
  if (
    Array.isArray(data?.rows) &&
    typeof data.question === "string" &&
    (data.rows as unknown[]).some(
      (row) => record(row)?.kind === "session-aggregate",
    )
  ) {
    if (/\b(rate|percentage)\b/iu.test(data.question))
      return ["metrics", "limitation"];
    if (/\brelationship\b/iu.test(data.question))
      return ["relationship", "limitation"];
  }
  if (
    Array.isArray(data?.rows) &&
    (data.rows as unknown[]).some(
      (row) =>
        record(row)?.kind === "session-aggregate" &&
        record(row)?.failureSummary,
    ) &&
    typeof data.question === "string" &&
    /fail|error/iu.test(data.question) &&
    !/percentage|rate/iu.test(data.question)
  )
    return ["observation", "limitation"];
  if (!data?.toolEvents) return [];
  const question = typeof data.question === "string" ? data.question : "";
  if (
    data.intent === "correction" &&
    /\brisks?\b/iu.test(question) &&
    /\bvalidat\w*/iu.test(question)
  )
    return ["recommendation", "impact", "validation"];
  if (data.intent === "hypothesis" && /\balternative\b/iu.test(question))
    return /\bcite\b/iu.test(question)
      ? ["observation", "hypothesis", "alternative"]
      : ["hypothesis", "alternative"];
  return [];
}

function normalizeParts(
  text: string,
  parts: string[],
  data: Record<string, unknown> | undefined,
) {
  const answer = record(JSON.parse(text) as unknown);
  if (answer?.status !== "answered") return text;
  if (
    Object.keys(answer).some((key) => key !== "status" && !parts.includes(key))
  )
    throw providerFailure();
  return JSON.stringify({
    status: "answered",
    claims: parts.map((kind) => {
      const part = record(answer[kind]);
      if (!part || Object.hasOwn(part, "kind")) throw providerFailure();
      if (kind === "metrics" || kind === "relationship") {
        const { text, citations, requests, errors, percent, state, from, to } =
          part;
        if (
          typeof text !== "string" ||
          !text.trim() ||
          !Array.isArray(citations) ||
          citations.length !== 1 ||
          !Array.isArray(data?.rows)
        )
          throw providerFailure();
        const row = (data.rows as unknown[])
          .map(record)
          .find((r) => r?.handle === citations[0]);
        if (
          !row ||
          row.kind !== "session-aggregate" ||
          typeof requests !== "number" ||
          requests !== row.requests
        )
          throw providerFailure();
        let summary: string;
        if (kind === "metrics") {
          if (
            typeof errors !== "number" ||
            errors !== row.errors ||
            typeof percent !== "number" ||
            percent !== row.errorPercent
          )
            throw providerFailure();
          summary =
            errors +
            " errors in " +
            requests +
            " requests (" +
            percent +
            "%). ";
        } else {
          if (
            typeof from !== "number" ||
            typeof to !== "number" ||
            typeof state !== "string" ||
            from !== row.from ||
            to !== row.to ||
            state !== row.state
          )
            throw providerFailure();
          summary =
            "Pair " +
            from +
            " to " +
            to +
            " is " +
            state +
            " with " +
            requests +
            " observed requests. ";
        }
        return { kind: "interpretation", text: summary + text, citations };
      }
      if (kind === "observation" && parts.includes("limitation")) {
        const { httpStatus, ...claim } = part;
        if (
          typeof httpStatus !== "string" ||
          !/^[1-5][0-9]{2}$/u.test(httpStatus) ||
          typeof claim.text !== "string" ||
          !claim.text.trim()
        )
          throw providerFailure();
        return {
          ...claim,
          kind,
          text: "HTTP " + httpStatus + ". " + claim.text,
        };
      }
      return { ...part, kind };
    }),
  });
}

function localSchema(context: string) {
  const data = record(JSON.parse(context) as unknown);
  const rows = Array.isArray(data?.rows) ? (data.rows as unknown[]) : [];
  const handles = rows
    .map((row) => record(row)?.handle)
    .filter((value) => typeof value === "string");
  const concise = data?.intent === "configuration";
  const answer = {
    type: "object",
    additionalProperties: false,
    required: ["status", "claims"],
    properties: {
      status: { const: "answered" },
      claims: {
        type: "array",
        minItems: 1,
        maxItems: concise ? 1 : 3,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "text", "citations"],
          properties: {
            kind: {
              enum:
                data?.intent === "correction"
                  ? ["recommendation", "impact", "validation", "limitation"]
                  : data?.intent === "hypothesis"
                    ? ["hypothesis", "alternative", "limitation"]
                    : [
                        "summary",
                        "observation",
                        "hypothesis",
                        "alternative",
                        "limitation",
                        "recommendation",
                        "validation",
                        "impact",
                      ],
            },
            text: { type: "string", maxLength: 350 },
            citations: {
              type: "array",
              minItems: handles.length ? 1 : 0,
              maxItems: 4,
              items: handles.length ? { enum: handles } : { type: "string" },
            },
          },
        },
      },
    },
  };
  const declined = {
    type: "object",
    additionalProperties: false,
    required: ["status", "claims"],
    properties: {
      status: { enum: ["insufficient-evidence", "unsupported"] },
      claims: { type: "array", maxItems: 0, items: { type: "string" } },
    },
  };
  const parts = responseParts(data);
  if (parts.length) {
    const { text, citations } = answer.properties.claims.items.properties;
    const fields = Object.fromEntries(
      parts.map((part) => [
        part,
        {
          type: "object",
          additionalProperties: false,
          ...(part === "metrics" || part === "relationship"
            ? {
                properties: {
                  requests: { type: "integer" },
                  ...(part === "metrics"
                    ? {
                        errors: { type: "integer" },
                        percent: { type: "number" },
                      }
                    : {
                        from: { type: "integer" },
                        to: { type: "integer" },
                        state: {
                          enum: [
                            "correlated",
                            "ambiguous",
                            "runtime-only",
                            "unobserved",
                          ],
                        },
                      }),
                  text,
                  citations: { ...citations, maxItems: 1 },
                },
                required: [
                  "requests",
                  ...(part === "metrics"
                    ? ["errors", "percent"]
                    : ["from", "to", "state"]),
                  "text",
                  "citations",
                ],
              }
            : part === "observation" && parts.includes("limitation")
              ? {
                  properties: {
                    httpStatus: { type: "string", pattern: "^[1-5][0-9]{2}$" },
                    text,
                    citations,
                  },
                  required: ["httpStatus", "text", "citations"],
                }
              : {
                  properties: { text, citations },
                  required: ["text", "citations"],
                }),
        },
      ]),
    );
    return {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["status", ...parts],
          properties: { status: { const: "answered" }, ...fields },
        },
        declined,
      ],
    };
  }
  const final = { oneOf: [answer, declined] };
  if (
    rows.some((row) => record(row)?.kind === "session-aggregate") ||
    (Array.isArray(data?.toolEvents) && data.toolEvents.length >= 1)
  )
    return final;
  const tool = {
    type: "object",
    additionalProperties: false,
    required: ["tool"],
    properties: {
      tool: {
        type: "object",
        additionalProperties: false,
        required: ["name", "arguments"],
        properties: {
          name: { type: "string" },
          arguments: {
            type: "object",
            properties: {
              query: { type: "string" },
              node: { type: "string" },
              target: { type: "string" },
              citation: { type: "string" },
            },
            additionalProperties: false,
          },
        },
      },
    },
  };
  return { oneOf: [answer, declined, tool] };
}

export function createHttpProvider(
  options: HttpProviderOptions,
  request: typeof fetch = fetch,
): InvestigationProvider {
  const endpoint = endpointFrom(options);
  const local = options.kind !== "openai-compatible";
  const llama = options.kind === "llama.cpp";
  const timeout = options.timeoutMs ?? (llama ? 60_000 : 30_000);
  const maxOutput = options.maxOutputTokens ?? 1200;
  if (
    !/^[a-z0-9][a-z0-9._:/@-]{0,127}$/iu.test(options.model) ||
    !Number.isInteger(timeout) ||
    timeout < 1 ||
    timeout > 90_000 ||
    !Number.isInteger(maxOutput) ||
    maxOutput < 1 ||
    maxOutput > 4096 ||
    (!local && !options.credential) ||
    (options.credential !== undefined &&
      !/^[!-~]{1,512}$/u.test(options.credential))
  )
    throw new InvestigationError(
      "INVALID",
      "Invalid model provider configuration.",
    );
  const headers = new Headers({ "Content-Type": "application/json" });
  if (!local && options.credential)
    headers.set("Authorization", "Bearer " + options.credential);
  const model = options.model;
  return {
    kind: options.kind,
    processing: local ? "local" : "external",
    model,
    destination: endpoint.href,
    mode: "json",
    ...(local ? { tools: true } : {}),
    async checkConnection(signal) {
      const target = new URL(endpoint);
      target.pathname = local
        ? llama
          ? "/v1/models"
          : "/api/tags"
        : endpoint.pathname.replace(
            /\/chat\/completions$/u,
            "/models/" + encodeURIComponent(model),
          );
      const timeoutSignal = AbortSignal.timeout(Math.min(timeout, 5000));
      try {
        const combined = AbortSignal.any([signal, timeoutSignal]);
        combined.throwIfAborted();
        const probe = () =>
          request(target, {
            headers,
            redirect: "error",
            signal: combined,
          });
        let response = await probe();
        if (local && response.status === 503 && !combined.aborted) {
          await response.body?.cancel();
          combined.throwIfAborted();
          response = await probe();
        }
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          if (!local && response.status === 404) return "model-not-found";
          throw providerStatus(response.status, true);
        }
        const decoded = record(await readResponse(response));
        if (llama) {
          if (!Array.isArray(decoded?.data)) throw providerFailure();
          return (decoded.data as unknown[]).some(
            (item) => record(item)?.id === model,
          )
            ? "available"
            : "model-not-found";
        }
        if (local) {
          if (!Array.isArray(decoded?.models)) throw providerFailure();
          const tag = model.slice(model.lastIndexOf("/") + 1).includes(":")
            ? model
            : model + ":latest";
          return (decoded.models as unknown[]).some((item) => {
            const name = record(item)?.name;
            return name === model || name === tag;
          })
            ? "available"
            : "model-not-found";
        }
        if (decoded?.id !== model) throw providerFailure();
        return "available";
      } catch (error) {
        if (signal.aborted)
          throw new InvestigationError(
            "CANCELLED",
            "Provider check cancelled.",
          );
        if (timeoutSignal.aborted)
          throw new InvestigationError("TIMEOUT", "Provider check timed out.");
        if (error instanceof InvestigationError) throw error;
        throw new InvestigationError(
          "PROVIDER",
          "Model metadata could not be read. Check the configured endpoint, credentials and model.",
        );
      }
    },
    async complete(input, signal) {
      const timer = AbortSignal.timeout(timeout);
      const combined = AbortSignal.any([timer, signal]);
      const data = llama
        ? record(JSON.parse(input.context) as unknown)
        : undefined;
      const parts = responseParts(data);
      const runtime =
        Array.isArray(data?.rows) &&
        (data.rows as unknown[]).some(
          (row) => record(row)?.kind === "session-aggregate",
        );
      const messages = [
        {
          role: "system",
          content: runtime
            ? input.instruction +
              " All rows belong to one observation session. Each row describes a directed instance pair. The errors field counts sampled HTTP failures. sampleStatus is one cited response code. Incomplete coverage limits generalization but does not erase the sample. Report exact counts and the representative HTTP status for failure questions. Label limitations." +
              (parts.length
                ? parts[0] === "metrics" || parts[0] === "relationship"
                  ? " Return status answered, " +
                    parts[0] +
                    " and limitation objects. Both include short text and citations. Copy requests and " +
                    (parts[0] === "metrics"
                      ? "errors and percent (errorPercent)"
                      : "from, to and state") +
                    " as fields of " +
                    parts[0] +
                    " from one relevant cited row."
                  : " For answered responses use observation and limitation fields instead of claims, each with text and citations. The observation also requires httpStatus as a three-digit string copied from the cited sampleStatus."
                : "")
            : llama
              ? input.instruction +
                " Answer the current question directly using the rows. When there is relevant partial evidence, answer with a cited limitation and the available facts. Use review-guidance for proposed actions only. State uncertainty for unverifiable claims. Describe the declared direction of communication using entity handles. An advisory supports a possible cause even when runtime certainty is unavailable. Give concise, specific observations. When asked about port mappings, report the numeric published and target ports from the service-configuration row before reasoning about them. Distinguish effects on clients from the cause of a static mismatch. For a correction, start with a concrete recommendation from review-guidance, then give a risk and a validation step. When answering about files, cite the finding so the dashboard can show its locations. Never invent paths or runtime outcomes." +
                (parts.length
                  ? " For an answered response replace claims with these required fields, each containing text and citations: " +
                    parts.join(", ") +
                    ". In an observation report the cited configuration values with their exact numbers and roles. Use impact for risks and validation for verification steps."
                  : "")
              : input.instruction,
        },
        { role: "user", content: input.context },
      ];
      try {
        combined.throwIfAborted();
        if (
          Buffer.byteLength(input.context) +
            Buffer.byteLength(input.instruction) >
          48 * 1024
        )
          throw providerFailure();
        const body = llama
          ? {
              model,
              messages,
              temperature: 0,
              max_tokens: Math.min(maxOutput, 450),
              stream: true,
              stream_options: { include_usage: true },
              response_format: {
                type: "json_schema",
                json_schema: {
                  name: "investigation",
                  strict: true,
                  schema: localSchema(input.context),
                },
              },
            }
          : local
            ? {
                model,
                messages,
                stream: false,
                format: "json",
                options: { num_predict: maxOutput },
              }
            : {
                model,
                messages,
                stream: false,
                response_format: { type: "json_object" },
                max_completion_tokens: maxOutput,
              };
        const started = performance.now();
        const timings: NonNullable<ProviderOutput["timings"]> = {};
        const response = await request(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: combined,
          redirect: "error",
        });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw providerStatus(response.status, false);
        }
        const decoded = record(
          await readResponse(response, llama, started, timings),
        );
        let message: Record<string, unknown> | undefined;
        let usage: ProviderOutput["usage"];
        if (
          local &&
          decoded?.done === true &&
          decoded.done_reason !== "length"
        ) {
          message = record(decoded.message);
          usage = tokens(decoded.prompt_eval_count, decoded.eval_count);
        } else if ((!local || llama) && Array.isArray(decoded?.choices)) {
          const choice = record((decoded.choices as unknown[])[0]);
          if (choice?.finish_reason === "stop")
            message = record(choice.message);
          const counted = record(decoded.usage);
          usage = tokens(counted?.prompt_tokens, counted?.completion_tokens);
        }
        if (
          typeof message?.content !== "string" ||
          message.refusal ||
          Buffer.byteLength(message.content) > 16 * 1024
        )
          throw providerFailure();
        return {
          text: parts.length
            ? normalizeParts(message.content, parts, data)
            : message.content,
          ...(llama && timings.promptMs !== undefined ? { timings } : {}),
          ...(usage ? { usage } : {}),
        };
      } catch (error) {
        if (signal.aborted)
          throw new InvestigationError("CANCELLED", "Investigation cancelled.");
        if (timer.aborted)
          throw new InvestigationError(
            "TIMEOUT",
            "The model request timed out.",
          );
        if (error instanceof InvestigationError) throw error;
        throw new InvestigationError(
          "PROVIDER",
          "The model endpoint could not be reached or returned invalid data. Check the connection.",
        );
      }
    },
  };
}
