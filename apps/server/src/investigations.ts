import { randomBytes, randomUUID } from "node:crypto";
import {
  categories,
  disclosureFingerprint,
  investigate,
  InvestigationError,
  prepareInvestigation,
} from "@stacksentry/investigation";
import type {
  InvestigationProvider,
  InvestigationQuestion,
  InvestigationResult,
  InvestigationScope,
} from "@stacksentry/investigation";
import type { FastifyInstance } from "fastify";
import { ApiError } from "./security.js";

type Body = InvestigationQuestion & {
  scanId: string;
  comparisonScanId?: string;
  disclosure?: string;
  conversationId?: string;
};
type Job = {
  id: string;
  scanId: string;
  conversationId: string;
  state: "running" | "completed" | "failed" | "cancelled";
  comparisonScanId?: string;
  model: string;
  provider: string;
  durationMs?: number;
  createdAt: number;
  result?: InvestigationResult;
  toolActivity: { name: string; status: string }[];
  error?: { code: string; message: string };
  abort: AbortController;
};

const uuid = { type: "string", pattern: "^[a-f0-9-]{36}$" };
const properties = {
  scanId: uuid,
  comparisonScanId: uuid,
  question: { type: "string", minLength: 3, maxLength: 600 },
  category: { type: "string", enum: [...categories] },
  nodeId: { type: "string", minLength: 1, maxLength: 4096 },
  findingId: { type: "string", minLength: 1, maxLength: 4096 },
  systemFindingId: { type: "string", minLength: 1, maxLength: 4096 },
  systemEntityId: { type: "string", minLength: 1, maxLength: 4096 },
  systemRelationshipId: { type: "string", minLength: 1, maxLength: 4096 },
  conversationId: uuid,
};
const body = {
  type: "object",
  additionalProperties: false,
  required: ["scanId", "question", "category"],
  properties,
};
const params = {
  type: "object",
  required: ["id"],
  additionalProperties: false,
  properties: { id: uuid },
};

function publicJob({
  id,
  scanId,
  conversationId,
  state,
  createdAt,
  model,
  provider,
  durationMs,
  comparisonScanId,
  result,
  toolActivity,
  error,
}: Job) {
  return {
    schemaVersion: 1,
    id,
    scanId,
    conversationId,
    state,
    createdAt,
    comparisonScanId,
    telemetry: {
      model,
      provider,
      durationMs,
      toolCalls: toolActivity.length,
      usage: result?.usage,
      failure: error?.code ?? (state === "cancelled" ? "CANCELLED" : undefined),
    },
    result,
    toolActivity,
    error,
  };
}

export function registerInvestigations(
  app: FastifyInstance,
  provider: InvestigationProvider | undefined,
  authorize: (scanId: string) => void,
  scope: (scanId: string) => InvestigationScope,
  contextBytes: number,
  compare: (
    before: string,
    after: string,
  ) => Record<string, { added: number; removed: number; changed: number }>,
): void {
  function context(input: Body) {
    const primary = scope(input.scanId);
    if (!input.comparisonScanId) return primary;
    return {
      ...primary,
      comparison: compare(input.comparisonScanId, input.scanId),
    };
  }
  const prefix = "/api/v1/ai";
  const jobs = new Map<string, Job>();
  const conversations = new Map<
    string,
    {
      scanId: string;
      comparisonScanId?: string;
      touched: number;
      questions: string[];
      running: boolean;
    }
  >();
  const previews = new Map<
    string,
    {
      scanId: string;
      comparisonScanId?: string;
      conversationId?: string;
      digest: string;
      expires: number;
    }
  >();
  let running = 0;
  const active = () => {
    if (!provider)
      throw new ApiError(
        503,
        "AI_UNAVAILABLE",
        "No investigation provider is enabled.",
      );
    return provider;
  };
  const list = () =>
    provider
      ? [
          {
            kind: provider.kind,
            model: provider.model,
            processing: provider.processing,
            mode: provider.mode,
            capabilities: {
              tools:
                provider.tools === true && provider.processing !== "external",
              streaming: provider.kind === "llama.cpp",
              metadata: !!provider.checkConnection,
            },
          },
        ]
      : [];
  function cleanup(): void {
    const cutoff = Date.now() - 15 * 60_000;
    for (const [id, job] of jobs)
      if (job.state !== "running" && job.createdAt < cutoff) jobs.delete(id);
    for (const [id, preview] of previews)
      if (preview.expires <= Date.now()) previews.delete(id);
    for (const [id, conversation] of conversations)
      if (!conversation.running && conversation.touched < cutoff)
        conversations.delete(id);
  }
  function getConversation(
    id: string,
    scanId?: string,
    comparisonScanId?: string,
  ) {
    const conversation = conversations.get(id);
    if (!conversation)
      throw new ApiError(404, "NOT_FOUND", "Conversation was not found.");
    authorize(conversation.scanId);
    if (conversation.comparisonScanId) authorize(conversation.comparisonScanId);
    if (
      scanId &&
      (conversation.scanId !== scanId ||
        conversation.comparisonScanId !== comparisonScanId)
    )
      throw new ApiError(
        409,
        "CONVERSATION_SCOPE",
        "Continue the conversation with its original scan.",
      );
    return conversation;
  }
  app.get<{ Params: { id: string } }>(
    prefix + "/conversations/:id",
    { schema: { params } },
    ({ params: { id } }) => {
      cleanup();
      const item = getConversation(id);
      return {
        schemaVersion: 1,
        id,
        scanId: item.scanId,
        turns: item.questions.length,
        running: item.running,
      };
    },
  );
  app.delete<{ Params: { id: string } }>(
    prefix + "/conversations/:id",
    { schema: { params } },
    ({ params: { id } }, reply) => {
      const item = getConversation(id);
      if (item.running)
        throw new ApiError(
          409,
          "CONVERSATION_ACTIVE",
          "Cancel or wait for the active investigation.",
        );
      conversations.delete(id);
      for (const [jobId, job] of jobs)
        if (job.conversationId === id) jobs.delete(jobId);
      return reply.code(204).send();
    },
  );
  function get(id: string): Job {
    cleanup();
    const job = jobs.get(id);
    if (!job)
      throw new ApiError(404, "NOT_FOUND", "Investigation was not found.");
    authorize(job.scanId);
    if (job.comparisonScanId) authorize(job.comparisonScanId);
    return job;
  }
  app.get(prefix + "/providers", () => ({
    schemaVersion: 1,
    providers: list(),
  }));
  app.get(prefix + "/configuration", () => ({
    schemaVersion: 1,
    enabled: provider !== undefined,
    externalDisclosureRequired: provider?.processing === "external",
    contextBytes,
  }));
  let checking = false;
  app.post(prefix + "/providers/check", async () => {
    const model = active();
    if (model.processing === "mock") return { status: "mock" };
    if (!model.checkConnection) return { status: "unsupported" };
    if (checking)
      throw new ApiError(
        429,
        "AI_CAPACITY",
        "A provider check is already running.",
      );
    checking = true;
    try {
      return { status: await model.checkConnection(AbortSignal.timeout(5500)) };
    } finally {
      checking = false;
    }
  });
  app.post<{ Body: Body }>(
    prefix + "/disclosure-preview",
    { schema: { body } },
    ({ body: input }) => {
      const model = active();
      cleanup();
      const conversation = input.conversationId
        ? getConversation(
            input.conversationId,
            input.scanId,
            input.comparisonScanId,
          )
        : undefined;
      if (model.processing !== "external")
        throw new ApiError(
          400,
          "DISCLOSURE_NOT_REQUIRED",
          "The configured model does not use external processing.",
        );
      const prepared = prepareInvestigation(
        context(input),
        input,
        new AbortController().signal,
        contextBytes,
        conversation?.questions,
      );
      if (!prepared.hasEvidence) return { schemaVersion: 1, required: false };
      cleanup();
      if (previews.size >= 32)
        throw new ApiError(
          429,
          "AI_CAPACITY",
          "Disclosure preview capacity reached.",
        );
      const token = randomBytes(32).toString("hex");
      previews.set(token, {
        scanId: input.scanId,
        ...(input.comparisonScanId
          ? { comparisonScanId: input.comparisonScanId }
          : {}),
        ...(input.conversationId
          ? { conversationId: input.conversationId }
          : {}),
        digest: disclosureFingerprint(model, prepared.prompt),
        expires: Date.now() + 5 * 60_000,
      });
      return {
        schemaVersion: 1,
        required: true,
        model: model.model,
        destination: model.destination,
        questionAndEvidence: prepared.prompt.context,
        instruction: prepared.prompt.instruction,
        fingerprint: token,
      };
    },
  );
  app.post<{ Body: Body }>(
    prefix + "/investigations",
    {
      schema: {
        body: {
          ...body,
          properties: {
            ...properties,
            disclosure: { type: "string", pattern: "^[a-f0-9]{64}$" },
          },
        },
      },
    },
    ({ body: input }, reply) => {
      const model = active();
      cleanup();
      if (running >= 2 || jobs.size >= 32)
        throw new ApiError(
          429,
          "AI_CAPACITY",
          "Investigation capacity reached. Try again later.",
        );
      const abort = new AbortController();
      const conversationId = input.conversationId ?? randomUUID();
      const conversation = input.conversationId
        ? getConversation(
            input.conversationId,
            input.scanId,
            input.comparisonScanId,
          )
        : {
            scanId: input.scanId,
            ...(input.comparisonScanId
              ? { comparisonScanId: input.comparisonScanId }
              : {}),
            touched: Date.now(),
            questions: [],
            running: false,
          };
      if (conversation.running)
        throw new ApiError(
          409,
          "CONVERSATION_ACTIVE",
          "Wait for the active investigation.",
        );
      if (!input.conversationId && conversations.size >= 32)
        throw new ApiError(
          429,
          "AI_CAPACITY",
          "Conversation capacity reached.",
        );
      const prepared = prepareInvestigation(
        context(input),
        input,
        abort.signal,
        contextBytes,
        conversation.questions,
      );
      let authorization: string | undefined;
      if (model.processing === "external" && prepared.hasEvidence) {
        const token = input.disclosure ?? "";
        const preview = previews.get(token);
        const digest = disclosureFingerprint(model, prepared.prompt);
        if (
          !preview ||
          preview.scanId !== input.scanId ||
          preview.comparisonScanId !== input.comparisonScanId ||
          preview.conversationId !== input.conversationId ||
          preview.digest !== digest
        )
          throw new ApiError(
            403,
            "AI_DISCLOSURE",
            "Review and authorize the exact external model payload.",
          );
        previews.delete(token);
        authorization = digest;
      }
      const job: Job = {
        id: randomUUID(),
        scanId: input.scanId,
        ...(input.comparisonScanId
          ? { comparisonScanId: input.comparisonScanId }
          : {}),
        conversationId,
        state: "running",
        provider: model.kind,
        model: model.model,
        createdAt: Date.now(),
        abort,
        toolActivity: prepared.toolEvents,
      };
      const timeout = AbortSignal.timeout(90_000);
      const signal = AbortSignal.any([abort.signal, timeout]);
      jobs.set(job.id, job);
      conversations.set(conversationId, conversation);
      conversation.running = true;
      running++;
      const accepted = publicJob(job);
      void investigate(model, prepared, signal, authorization)
        .then((result) => {
          if (job.state === "running") {
            job.durationMs = Date.now() - job.createdAt;
            job.result = result;
            job.state = "completed";
            conversation.questions.push(input.question.trim());
            if (conversation.questions.length > 3)
              conversation.questions.shift();
          }
        })
        .catch((cause: unknown) => {
          if (job.state !== "running") return;
          job.durationMs = Date.now() - job.createdAt;
          job.state = "failed";
          if (prepared.plan && !abort.signal.aborted) {
            job.result = {
              schemaVersion: 1,
              scanId: job.scanId,
              scanStatus: prepared.scanStatus,
              status: "insufficient-evidence",
              claims: [],
              truncated: prepared.wasTruncated(),
              limitations: [
                "Model unavailable. Showing only the stored rule guidance.",
              ],
              plan: {
                ...prepared.plan,
                locations:
                  prepared.refs.get(prepared.plan.evidence)?.locations ?? [],
              },
            };
          }
          job.error = timeout.aborted
            ? { code: "TIMEOUT", message: "The investigation timed out." }
            : cause instanceof InvestigationError
              ? { code: cause.code, message: cause.message }
              : {
                  code: "PROVIDER",
                  message: "The investigation could not be completed.",
                };
        })
        .finally(() => {
          running--;
          conversation.touched = Date.now();
          conversation.running = false;
        });
      return reply.code(202).send(accepted);
    },
  );
  app.get<{ Params: { id: string } }>(
    prefix + "/investigations/:id",
    { schema: { params } },
    ({ params: { id } }) => publicJob(get(id)),
  );
  app.post<{ Params: { id: string } }>(
    prefix + "/investigations/:id/cancel",
    { schema: { params } },
    ({ params: { id } }) => {
      const job = get(id);
      if (job.state === "running") {
        job.durationMs = Date.now() - job.createdAt;
        job.state = "cancelled";
        job.abort.abort();
      }
      return publicJob(job);
    },
  );
  app.addHook("onClose", (_app, done) => {
    for (const job of jobs.values()) job.abort.abort();
    jobs.clear();
    previews.clear();
    conversations.clear();
    done();
  });
}
