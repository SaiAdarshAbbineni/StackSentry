const fs = require("node:fs/promises");
const path = require("node:path");
const origin = "http://127.0.0.1:4318";
async function identity(root) {
  const info = await fs.lstat(root, { bigint: true });
  if (!info.isDirectory() || (await fs.realpath(root)) !== root)
    throw Error("Invalid workspace");
  return info.dev + ":" + info.ino;
}
async function evidence(root, stamp, p, since) {
  if (
    (await identity(root)) !== stamp ||
    !p.file ||
    p.file.startsWith("redacted/") ||
    p.file
      .split("/")
      .some((s) => !s || s === "." || s === ".." || /[\\:\0]/u.test(s))
  )
    throw Error("Unverified path");
  const file = path.join(root, p.file);
  const stat = await fs.lstat(file);
  if (
    !stat.isFile() ||
    stat.mtimeMs > since ||
    stat.ctimeMs > since ||
    (await fs.realpath(file)) !== file ||
    !Number.isSafeInteger(p.line) ||
    !Number.isSafeInteger(p.column) ||
    p.line < 1 ||
    p.column < 1
  )
    throw Error("Stale or invalid evidence");
  return file;
}
function client(token, base = origin) {
  if (
    !/^[a-f0-9]{64}$/u.test(token) ||
    !/^http:\/\/127\.0\.0\.1:\d+$/u.test(base)
  )
    throw Error("Invalid connection");
  return async function request(route, body, signal) {
    const response = await fetch(base + "/api/v1" + route, {
      redirect: "error",
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.any([
        AbortSignal.timeout(15000),
        ...(signal ? [signal] : []),
      ]),
    });
    if (!response.ok) throw Error("Service unavailable or scan stale");
    const reader = response.body.getReader(),
      chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > 4000000) {
        await reader.cancel();
        throw Error("Oversize response");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString());
  };
}
async function poll(api, route, signal, update) {
  try {
    for (let i = 0; i < 300; i++) {
      const row = await api(route, undefined, signal);
      const state = row.status ?? row.state;
      update(state);
      if (["COMPLETED", "PARTIAL", "completed"].includes(state)) return row;
      if (!["QUEUED", "RUNNING", "running"].includes(state))
        throw Error("Job failed");
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw Error("Timed out");
  } catch (error) {
    await api(route + "/cancel", {}).catch(() => {});
    throw error;
  }
}
module.exports = { client, identity, evidence, poll, origin };
