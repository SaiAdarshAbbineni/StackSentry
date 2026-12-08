import type { FastifyInstance } from "fastify";
import type { ScanScheduler } from "@stacksentry/jobs";
import type { ScanStorage } from "@stacksentry/storage";
import { ApiError } from "./security.js";
import { idParams } from "./schemas.js";

const activeStates = new Set(["QUEUED", "RUNNING"]);

export function registerEvents(
  app: FastifyInstance,
  storage: ScanStorage,
  scheduler: ScanScheduler,
): void {
  const closers = new Set<() => void>();
  app.addHook("preClose", (done) => {
    for (const close of closers) close();
    done();
  });
  app.get<{ Params: { id: string } }>(
    "/api/v1/scans/:id/events",
    { schema: { params: idParams } },
    (request, reply) => {
      const { id } = request.params;
      const scan = storage.getScan(id);
      if (!scan) throw new ApiError(404, "NOT_FOUND", "Scan was not found.");
      if (closers.size >= 16)
        throw new ApiError(429, "CAPACITY", "Too many active event streams.");

      reply.hijack();
      const response = reply.raw;
      response.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        Connection: "keep-alive",
      });
      const cleanups: (() => void)[] = [];
      let sequence = 0;
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        closers.delete(close);
        for (const cleanup of cleanups) cleanup();
        response.off("close", close);
        response.off("error", close);
        if (!response.destroyed) response.end();
      };
      function emit(name: string, payload: object): void {
        if (closed) return;
        if (
          !response.write(
            `id: ${++sequence}\nevent: ${name}\ndata: ${JSON.stringify(payload)}\n\n`,
          )
        ) {
          close();
          response.destroy();
        }
      }

      closers.add(close);
      response.on("close", close);
      response.on("error", close);
      emit("scan.snapshot", {
        version: 1,
        scanId: id,
        status: scan.status,
        timestamp: Date.now(),
      });
      if (closed || !activeStates.has(scan.status)) {
        close();
        return;
      }
      const unsubscribe = scheduler.subscribe((event) => {
        if (event.scanId !== id) return;
        const name =
          event.progress?.type === "STAGE_STARTED"
            ? "scan.stage.started"
            : event.progress
              ? event.progress.type === "STAGE_FAILED"
                ? "scan.stage.failed"
                : "scan.stage.completed"
              : `scan.${event.status.toLowerCase()}`;
        emit(name, event);
        if (!activeStates.has(event.status)) close();
      });
      cleanups.push(unsubscribe);
      const timer = setInterval(() => {
        if (!response.write(": heartbeat\n\n")) {
          close();
          response.destroy();
        }
      }, 15_000);
      timer.unref();
      cleanups.push(() => clearInterval(timer));
    },
  );
}
