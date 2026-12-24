import { createHash } from "node:crypto";
export interface SourceFingerprint {
  schemaVersion: 1;
  path: string;
  sha256: string;
  identity: string;
  size: number;
}
export type Capture = (file: SourceFingerprint) => void;
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { isIgnoredDirectory, isSensitiveName } from "@stacksentry/discovery";

export type TextReadResult =
  | { status: "ok"; text: string }
  | {
      status:
        | "invalid-path"
        | "unreadable"
        | "unsupported"
        | "too-large"
        | "binary"
        | "cancelled";
    };

const BYTE_CEILING = 1024 * 1024;
const WINDOWS_DEVICE = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/iu;

export async function readRepositoryText(
  root: string,
  path: string,
  maxBytes: number,
  signal?: AbortSignal,
  capture?: Capture,
): Promise<TextReadResult> {
  const segments = path.split("/");
  if (
    !isAbsolute(root) ||
    /[\\:\p{Cc}]/u.test(path) ||
    segments.some(
      (name, index) =>
        name === "" ||
        /[. ]$/u.test(name) ||
        WINDOWS_DEVICE.test(name) ||
        isSensitiveName(name) ||
        (index < segments.length - 1 && isIgnoredDirectory(name)),
    )
  )
    return { status: "invalid-path" };
  if (
    !Number.isSafeInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > BYTE_CEILING
  ) {
    throw new RangeError("Text byte limit must be between 1 and 1048576.");
  }
  if (signal?.aborted) return { status: "cancelled" };

  const expectedRoot = resolve(root);
  let filename = expectedRoot;
  try {
    if (relative(expectedRoot, await realpath(expectedRoot)) !== "") {
      return { status: "invalid-path" };
    }
    for (const [index, segment] of segments.entries()) {
      if (signal?.aborted) return { status: "cancelled" };
      filename = join(filename, segment);
      const entry = await lstat(filename);
      if (entry.isSymbolicLink()) return { status: "unsupported" };
      if (index < segments.length - 1 && !entry.isDirectory())
        return { status: "unsupported" };
    }

    const before = await lstat(filename, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n)
      return { status: "unsupported" };
    if (before.size > BigInt(maxBytes)) return { status: "too-large" };
    if (relative(filename, await realpath(filename)) !== "")
      return { status: "invalid-path" };
    if (signal?.aborted) return { status: "cancelled" };
    const flags =
      process.platform === "win32"
        ? constants.O_RDONLY
        : constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
    const file = await open(filename, flags);
    try {
      const opened = await file.stat({ bigint: true });
      const current = await lstat(filename, { bigint: true });
      if (
        !opened.isFile() ||
        opened.nlink !== 1n ||
        current.nlink !== 1n ||
        before.ctimeNs !== opened.ctimeNs ||
        !current.isFile() ||
        opened.ino === 0n ||
        (before.dev !== 0n && before.dev !== opened.dev) ||
        (current.dev !== 0n && current.dev !== opened.dev) ||
        opened.ino !== before.ino ||
        current.ino !== opened.ino ||
        relative(filename, await realpath(filename)) !== ""
      ) {
        return { status: "unsupported" };
      }
      if (opened.size > BigInt(maxBytes)) return { status: "too-large" };
      // The opened size is already bounded. A second stat rejects growth,
      // truncation, or metadata changes before any bytes are decoded.
      const buffer = Buffer.alloc(Number(opened.size));
      let offset = 0;
      while (offset < buffer.length) {
        if (signal?.aborted) return { status: "cancelled" };
        const { bytesRead } = await file.read(
          buffer,
          offset,
          buffer.length - offset,
          offset,
        );
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      if (signal?.aborted) return { status: "cancelled" };
      const after = await file.stat({ bigint: true });
      // Recheck the pathname as well as the descriptor before releasing bytes.
      const finalEntry = await lstat(filename, { bigint: true });
      if (
        !finalEntry.isFile() ||
        finalEntry.nlink !== 1n ||
        finalEntry.ino !== opened.ino ||
        (finalEntry.dev !== 0n && finalEntry.dev !== opened.dev) ||
        finalEntry.ctimeNs !== opened.ctimeNs ||
        relative(filename, await realpath(filename)) !== ""
      )
        return { status: "unsupported" };
      if (signal?.aborted) return { status: "cancelled" };
      if (after.size > BigInt(maxBytes)) return { status: "too-large" };
      if (
        after.size !== BigInt(offset) ||
        after.size !== opened.size ||
        after.mtimeNs !== opened.mtimeNs ||
        after.ctimeNs !== opened.ctimeNs
      )
        return { status: "unreadable" };
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(
          buffer.subarray(0, offset),
        );
        if (/[\p{Cc}]/u.test(text.replace(/[\t\r\n]/gu, "")))
          return { status: "binary" };
        if (
          capture &&
          opened.nlink === 1n &&
          buffer.length <= 65536 &&
          Buffer.from(text).equals(buffer)
        ) {
          capture({
            schemaVersion: 1,
            path,
            size: buffer.length,
            sha256: createHash("sha256").update(buffer).digest("hex"),
            identity: [opened.dev, opened.ino, opened.ctimeNs].join(":"),
          });
        }
        return { status: "ok", text };
      } catch {
        return { status: "binary" };
      }
    } finally {
      await file.close();
    }
  } catch {
    return { status: signal?.aborted ? "cancelled" : "unreadable" };
  }
}
