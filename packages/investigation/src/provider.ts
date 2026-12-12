export type ProviderKind = "mock" | "ollama" | "openai-compatible";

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
    "The configured model could not complete the request.",
  );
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
    const local = options.kind === "ollama";
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (local
        ? !["http:", "https:"].includes(url.protocol) ||
          !["127.0.0.1", "[::1]"].includes(url.hostname) ||
          url.pathname !== "/api/chat"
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

async function readResponse(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw providerFailure();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let result = "";
  let bytes = 0;
  try {
    for (;;) {
      const chunk: unknown = await reader.read();
      const resultChunk = record(chunk);
      if (resultChunk?.done === true)
        return JSON.parse(result + decoder.decode()) as unknown;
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

export function createHttpProvider(
  options: HttpProviderOptions,
  request: typeof fetch = fetch,
): InvestigationProvider {
  const endpoint = endpointFrom(options);
  const local = options.kind === "ollama";
  const timeout = options.timeoutMs ?? 30_000;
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
  if (options.credential)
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
        ? "/api/tags"
        : endpoint.pathname.replace(
            /\/chat\/completions$/u,
            "/models/" + encodeURIComponent(model),
          );
      const timeoutSignal = AbortSignal.timeout(Math.min(timeout, 5000));
      try {
        const combined = AbortSignal.any([signal, timeoutSignal]);
        combined.throwIfAborted();
        const response = await request(target, {
          headers,
          redirect: "error",
          signal: combined,
        });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          if (!local && response.status === 404) return "model-not-found";
          throw providerFailure();
        }
        const decoded = record(await readResponse(response));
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
      } catch {
        if (signal.aborted)
          throw new InvestigationError(
            "CANCELLED",
            "Provider check cancelled.",
          );
        if (timeoutSignal.aborted)
          throw new InvestigationError("TIMEOUT", "Provider check timed out.");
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
        { role: "system", content: input.instruction },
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
        const body = local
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
          throw providerFailure();
        }
        const decoded = record(await readResponse(response));
        let message: Record<string, unknown> | undefined;
        let usage: ProviderOutput["usage"];
        if (
          local &&
          decoded?.done === true &&
          decoded.done_reason !== "length"
        ) {
          message = record(decoded.message);
          usage = tokens(decoded.prompt_eval_count, decoded.eval_count);
        } else if (!local && Array.isArray(decoded?.choices)) {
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
      } catch {
        if (signal.aborted)
          throw new InvestigationError("CANCELLED", "Investigation cancelled.");
        if (timer.aborted)
          throw new InvestigationError(
            "TIMEOUT",
            "The model request timed out.",
          );
        throw providerFailure();
      }
    },
  };
}
