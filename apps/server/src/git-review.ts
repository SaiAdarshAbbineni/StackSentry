import { tmpdir } from "node:os";
import { Worker } from "node:worker_threads";
import type { FastifyInstance } from "fastify";
import { ApiError } from "./security.js";
import { idParams } from "./schemas.js";

const revision = { type: "string", pattern: "^(HEAD|[a-f0-9]{40})$" };
export function registerGitReview(
  app: FastifyInstance,
  rootFor: (id: string) => string,
) {
  let running: Worker | undefined;
  app.addHook("preClose", (done) => {
    running?.postMessage("cancel");
    done();
  });
  app.post<{
    Params: { id: string };
    Body: { base: string; head: string; consent: true };
  }>(
    "/api/v1/repositories/:id/git-review",
    {
      schema: {
        params: idParams,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["base", "head", "consent"],
          properties: {
            base: revision,
            head: revision,
            consent: { const: true },
          },
        },
      },
    },
    async (req, reply) => {
      if (running)
        throw new ApiError(
          429,
          "BUSY",
          "A local comparison is already running.",
        );
      const root = rootFor(req.params.id);
      const { base, head } = req.body;
      const worker = new Worker(
        new URL("../../cli/dist/review-worker.js", import.meta.url),
        {
          workerData: { root, base, head },
          resourceLimits: { maxOldGenerationSizeMb: 512 },
          execArgv: [],
          env: {
            PATH: process.env.PATH ?? "",
            ...(process.env.SystemRoot
              ? { SystemRoot: process.env.SystemRoot }
              : {}),
            // Worker env stringifies absent values, including unset Unix TMPDIR.
            TEMP: tmpdir(),
            TMP: tmpdir(),
            TMPDIR: tmpdir(),
          },
        },
      );
      running = worker;
      let cancelled = false;
      const stop = () => {
        cancelled = true;
        worker.postMessage("cancel");
      };
      const timer = setTimeout(stop, 90000);
      reply.raw.once("close", stop);
      try {
        const result = await new Promise<unknown>((resolve) => {
          worker.once("message", resolve);
          worker.once("error", () => resolve(null));
          worker.once("exit", () => resolve(null));
        });
        if (!result || cancelled || rootFor(req.params.id) !== root)
          throw new ApiError(
            422,
            "REVIEW_UNAVAILABLE",
            "Review unavailable. Check revisions, repository identity and bounds.",
          );
        return reply.header("Cache-Control", "no-store").send(result);
      } finally {
        clearTimeout(timer);
        reply.raw.off("close", stop);
        running = undefined;
      }
    },
  );
}
