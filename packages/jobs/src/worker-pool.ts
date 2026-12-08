import { EventEmitter } from "node:events";
import { Worker } from "node:worker_threads";
import { record } from "./protocol.js";
import type { WorkerTask, WorkerTransport } from "./protocol.js";

interface Slot {
  worker: Worker;
  key: string;
  job?: JobEvents;
  retiring: boolean;
}
type JobEvents = EventEmitter<{
  message: [unknown];
  error: [];
  exit: [number];
}>;

export class ScanWorkerPool {
  readonly #slots = new Set<Slot>();

  start(task: WorkerTask): WorkerTransport {
    const key = task.repositoryId ?? task.root;
    const idle = [...this.#slots].filter((slot) => !slot.job && !slot.retiring);
    const slot =
      idle.find((entry) => entry.key === key) ?? idle[0] ?? this.#create();
    const job = new EventEmitter<{
      message: [unknown];
      error: [];
      exit: [number];
    }>();
    slot.key = key;
    slot.job = job;
    slot.worker.ref();
    try {
      slot.worker.postMessage({ type: "scan", task });
    } catch (error) {
      delete slot.job;
      void this.#retire(slot).catch(() => undefined);
      throw error;
    }
    return {
      on: job.on.bind(job),
      postMessage: (message) => {
        if (slot.job === job) slot.worker.postMessage(message);
      },
      terminate: () =>
        slot.job === job ? this.#retire(slot) : Promise.resolve(0),
    };
  }

  #create(): Slot {
    const worker = new Worker(new URL("./worker.js", import.meta.url), {
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 384 },
    });
    const slot: Slot = { worker, key: "", retiring: false };
    this.#slots.add(slot);
    worker.on("message", (value: unknown) => {
      const job = slot.job;
      if (!job || slot.retiring) return;
      const type = record(value)?.type;
      job.emit("message", value);
      // A protocol rejection can retire the slot synchronously.
      if (!slot.retiring && (type === "result" || type === "failure")) {
        delete slot.job;
        worker.unref();
        job.emit("exit", 0);
      }
    });
    worker.on("error", () => {
      slot.job?.emit("error");
    });
    worker.on("exit", (code) => {
      this.#slots.delete(slot);
      slot.job?.emit("exit", code || 1);
    });
    return slot;
  }

  #retire(slot: Slot): Promise<number> {
    slot.retiring = true;
    return slot.worker.terminate();
  }

  async close(): Promise<void> {
    await Promise.all([...this.#slots].map((slot) => this.#retire(slot)));
  }

  forget(repositoryId: string): void {
    for (const slot of this.#slots)
      if (slot.key === repositoryId && !slot.job && !slot.retiring)
        void this.#retire(slot).catch(() => undefined);
  }
}
