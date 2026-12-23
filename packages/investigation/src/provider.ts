export type ProviderKind =
  "mock" | "llama.cpp" | "ollama" | "openai-compatible";

export interface ProviderInput {
  instruction: string;
  context: string;
}

export interface ProviderOutput {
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
        return decodeStream(result);
      }
      const value = resultChunk?.value;
      if (!(value instanceof Uint8Array)) throw providerFailure();
      bytes += value.byteLength;
      if (bytes > 64 * 1024) throw providerFailure();
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

// Buffer bounded SSE frames until a stop marker. No unvalidated text is
// forwarded to a client or to another tool.
function decodeStream(data: string) {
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
function localSchema(context: string) {
  const data = record(JSON.parse(context) as unknown);
  const rows = Array.isArray(data?.rows) ? (data.rows as unknown[]) : [];
  const handles = rows
    .map((row) => record(row)?.handle)
    .filter((value) => typeof value === "string");
  const answer = {
    type: "object",
    additionalProperties: false,
    required: ["status", "claims"],
    properties: {
      status: { const: "answered" },
      claims: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["kind", "text", "citations"],
          properties: {
            kind: {
              enum: [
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
  const final = { oneOf: [answer, declined] };
  if (Array.isArray(data?.toolEvents) && data.toolEvents.length >= 3)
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
  const question = typeof data?.question === "string" ? data.question : "";
  const requested =
    /\bUse (get_system_architecture|get_communication_relationships|get_service_configuration) before answering\./u.exec(
      question,
    );
  if (requested && !data?.toolEvents)
    return {
      type: "object",
      properties: {
        tool: {
          type: "object",
          properties: {
            name: {
              enum: [
                "get_system_architecture",
                "get_communication_relationships",
                "get_service_configuration",
              ],
            },
            arguments: {
              type: "object",
              properties: {},
              additionalProperties: false,
            },
          },
          required: ["name", "arguments"],
          additionalProperties: false,
        },
      },
      required: ["tool"],
      additionalProperties: false,
    };
  if (requested) return final;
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
      const messages = [
        {
          role: "system",
          content: llama
            ? input.instruction +
              " Answer the current question directly using the rows. When there is relevant partial evidence, answer with a cited limitation and the available facts. Use review-guidance for proposed actions only. State uncertainty for unverifiable claims. Describe the declared direction of communication using entity handles. An advisory supports a possible cause even when runtime certainty is unavailable. Give concise, specific observations. When asked about port mappings, report the numeric published and target ports from the service-configuration row before reasoning about them. Distinguish effects on clients from the cause of a static mismatch. For a correction, start with a concrete recommendation from review-guidance, then give a risk and a validation step. When answering about files, cite the finding so the dashboard can show its locations. Never invent paths or runtime outcomes."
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
        const decoded = record(await readResponse(response, llama));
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
        return { text: message.content, ...(usage ? { usage } : {}) };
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
