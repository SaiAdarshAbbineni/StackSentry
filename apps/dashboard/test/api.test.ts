import { afterEach, expect, test, vi } from "vitest";
import { graph, makeApi, scan, streamScan } from "../src/api.js";

afterEach(() => {
  vi.restoreAllMocks();
});

test("rejects unfamiliar statuses and malformed graph response shapes", () => {
  expect(() =>
    scan({ id: "id", repositoryId: "repo", status: "DONE" }),
  ).toThrow("Unexpected scan state");
  expect(() =>
    graph({
      nodes: [],
      edges: [],
      truncated: "false",
      totals: { nodes: 0, edges: 0 },
    }),
  ).toThrow("Unexpected API response");
});

test("reports authentication failure without displaying untrusted response messages", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("private server detail", { status: 401 }),
  );
  await expect(makeApi("fixture")("/scans", scan)).rejects.toThrow(
    "The local token was rejected.",
  );
});

test("decodes fragmented SSE frames and ignores heartbeats", async () => {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of [
        ": heartbeat\n\nid: 1\ndata:",
        ' {"version":1,"status":"RUNNING"}\n',
        '\ndata: {"version":1,"status":"COMPLETED"}\n\n',
      ]) {
        controller.enqueue(encoder.encode(part));
      }
      controller.close();
    },
  });
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body));
  const events: unknown[] = [];
  await streamScan("fixture", "scan", new AbortController().signal, (event) =>
    events.push(event),
  );
  expect(events).toEqual([
    { version: 1, status: "RUNNING" },
    { version: 1, status: "COMPLETED" },
  ]);
});
