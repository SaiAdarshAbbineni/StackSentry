import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  readdir,
  realpath,
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import {
  isIgnoredDirectory,
  isSensitiveName,
  scanRepository,
} from "@stacksentry/core";

export const revision = /^(?:HEAD|[0-9a-f]{40})$/u;
export function validPath(p: string) {
  return (
    p.length > 0 &&
    p.length <= 512 &&
    p
      .split("/")
      .every(
        (x) =>
          /^[a-zA-Z0-9_@. +\-]+$/u.test(x) &&
          !/[. ]$/u.test(x) &&
          !/^(\.git|con|prn|aux|nul|com\d|lpt\d)(\.|$)/iu.test(x),
      )
  );
}
function requireSafe(ok: unknown): asserts ok {
  if (!ok) throw new Error("Unsafe or unsupported Git input");
}
function records(data: Buffer) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  requireSafe(!text || text.endsWith("\0"));
  const rows = text.split("\0");
  rows.pop();
  requireSafe(rows.length <= 30000);
  return rows;
}
export function changes(data: Buffer, range = false) {
  const rows = records(data);
  const out: {
    file: string;
    previous?: string;
    staged: string;
    unstaged: string;
  }[] = [];
  for (let i = 0; i < rows.length; i++) {
    const line = rows[i]!;
    const code = range ? line : line.slice(0, 2);
    requireSafe(
      range
        ? /^(A|D|M|T|R\d{1,3})$/u.test(code)
        : /^(?:\?\?|[ MADRT][ MADRT]) /u.test(line),
    );
    let file = range ? rows[++i] : line.slice(3);
    let previous: string | undefined;
    if (code.includes("R")) {
      previous = rows[++i];
      requireSafe(previous && validPath(previous));
      if (range) {
        requireSafe(file && validPath(file));
        [file, previous] = [previous, file];
      }
    }
    requireSafe(file && validPath(file) && out.length < 2000);
    out.push({
      file,
      ...(previous ? { previous } : {}),
      staged: range ? "" : code[0]!.trim(),
      unstaged: range ? code : code[1]!.trim(),
    });
  }
  return out;
}
export async function gitReview(
  path: string,
  base?: string,
  head = "HEAD",
  signal?: AbortSignal,
  statusOnly = false,
) {
  requireSafe((!base || revision.test(base)) && revision.test(head));
  requireSafe(path.trim() && !/^[\\/]{2}/u.test(path));
  const root = resolve(path),
    git = join(root, ".git");
  async function identity(p: string) {
    const stat = await lstat(p, { bigint: true });
    requireSafe(stat.isDirectory() && (await realpath(p)) === p);
    return [stat.dev, stat.ino].join(":");
  }
  const id = await identity(root),
    meta = await identity(git);
  async function file(name: string, limit = 1024, optional = false) {
    const p = join(git, name);
    const stat = await lstat(p).catch((e: unknown) => {
      if (optional && (e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    });
    if (!stat) return;
    requireSafe(
      stat.isFile() && stat.size <= limit && (await realpath(p)) === p,
    );
    return readFile(p);
  }
  const raw = (await file("HEAD"))?.toString().trim();
  requireSafe(raw);
  let branch: string | null = null,
    commit = raw;
  if (raw.startsWith("ref: refs/heads/")) {
    const ref = raw.slice(5);
    branch = ref.slice(11);
    requireSafe(validPath(ref) && /^[\w./-]+$/u.test(branch));
    commit =
      (await file(ref, 128, true))?.toString().trim() ??
      (await file("packed-refs", 2000000, true))
        ?.toString()
        .split("\n")
        .find((x) => x.endsWith(" " + ref))
        ?.split(" ")[0] ??
      "";
  }
  requireSafe(/^[a-f0-9]{40}$/u.test(commit));
  const objects = join(git, "objects");
  const objectId = await identity(objects);
  // Reject indirection through loose object or pack directories before invoking Git.
  for (const entry of await readdir(objects, { withFileTypes: true })) {
    requireSafe(
      entry.isDirectory() &&
        !entry.isSymbolicLink() &&
        /^(?:info|pack|[0-9a-f]{2})$/u.test(entry.name),
    );
    const folder = join(objects, entry.name);
    const children = await readdir(folder, { withFileTypes: true });
    requireSafe(
      children.length <= 50000 &&
        children.every((c) => c.isFile() && !c.isSymbolicLink()),
    );
  }
  requireSafe(!(await file("objects/info/alternates", 1024, true)));
  const temp = await mkdtemp(join(await realpath(tmpdir()), "ss-review-"));
  const repo = join(temp, "meta");
  try {
    await mkdir(join(repo, "refs"), { recursive: true });
    await mkdir(join(repo, "objects"));
    await writeFile(join(repo, "HEAD"), commit + "\n");
    const env = {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null",
      GIT_OPTIONAL_LOCKS: "0",
      GIT_TERMINAL_PROMPT: "0",
      GIT_NO_LAZY_FETCH: "1",
      GIT_OBJECT_DIRECTORY: objects,
      GIT_DIR: repo,
      GIT_WORK_TREE: root,
      GIT_ALLOW_PROTOCOL: "",
    };
    function run(
      args: string[],
      input?: string,
      maxBuffer = 4000000,
    ): Promise<Buffer> {
      signal?.throwIfAborted();
      return new Promise((ok, fail) => {
        const child = execFile(
          process.platform === "win32" ? "git.exe" : "git",
          [
            "--no-pager",
            "-c",
            "core.fsmonitor=false",
            "-c",
            "core.hooksPath=" + join(temp, "disabled"),
            ...args,
          ],
          {
            cwd: temp,
            env,
            encoding: "buffer",
            maxBuffer,
            timeout: 30000,
            windowsHide: true,
            ...(signal ? { signal } : {}),
          },
          (err, out) => (err ? fail(new Error("Git read failed")) : ok(out)),
        );
        // Non-batch commands may exit before even a zero-byte write on Linux.
        child.stdin?.on("error", fail);
        if (input) child.stdin?.end(input);
        else child.stdin?.end();
      });
    }
    const provenance = {
      repository: createHash("sha256")
        .update(root + id + meta)
        .digest("hex")
        .slice(0, 16),
      branch,
      commit,
      shallow: !!(await file("shallow", 1000000, true)),
    };
    async function verify() {
      requireSafe((await identity(objects)) === objectId);
      if (branch && (await file("refs/heads/" + branch, 128, true)))
        requireSafe(
          (await file("refs/heads/" + branch, 128))?.toString().trim() ===
            commit,
        );
      requireSafe(
        (await identity(root)) === id &&
          (await identity(git)) === meta &&
          (await file("HEAD"))?.toString().trim() === raw,
      );
    }
    if (!base) {
      const index = await file("index", 16000000, true);
      if (index) await writeFile(join(repo, "index"), index);
      const entries = changes(
        await run([
          "status",
          "--porcelain=v1",
          "-z",
          "--untracked-files=all",
          "--ignore-submodules=all",
          "--find-renames",
        ]),
      );
      await verify();
      return { provenance, entries };
    }
    const from = base === "HEAD" ? commit : base,
      to = head === "HEAD" ? commit : head;
    for (const rev of [from, to])
      requireSafe(
        (await run(["cat-file", "-t", rev])).toString().trim() === "commit",
      );
    const entries = changes(
      await run([
        "diff-tree",
        "--no-commit-id",
        "--name-status",
        "--no-ext-diff",
        "--no-textconv",
        "-r",
        "-M",
        "-l200",
        "-z",
        from,
        to,
        "--",
      ]),
      true,
    );
    if (statusOnly) {
      await verify();
      return { provenance: { ...provenance, base: from, head: to }, entries };
    }
    async function snapshot(rev: string, side: string) {
      const dest = join(temp, side);
      await mkdir(dest);
      const files: { name: string; oid: string; size: number }[] = [];
      let size = 0;
      for (const row of records(await run(["ls-tree", "-rlz", rev]))) {
        const result =
          /^100(?:644|755) blob ([a-f0-9]{40}) +(\d+)\t(.+)$/u.exec(row);
        requireSafe(result && validPath(result[3]!));
        const name = result[3]!,
          parts = name.split("/");
        if (
          parts.slice(0, -1).some(isIgnoredDirectory) ||
          isSensitiveName(parts.at(-1)!)
        )
          continue;
        size += Number(result[2]);
        requireSafe(
          size <= 32000000 &&
            files.length < 5000 &&
            Number(result[2]) <= 2000000,
        );
        files.push({ name, oid: result[1]!, size: Number(result[2]) });
      }
      const data = await run(
        ["cat-file", "--batch"],
        files.map((f) => f.oid + "\n").join(""),
        34000000,
      );
      let cursor = 0;
      for (const f of files) {
        signal?.throwIfAborted();
        const header = f.oid + " blob " + f.size + "\n";
        requireSafe(
          data.toString("ascii", cursor, cursor + header.length) === header,
        );
        cursor += header.length;
        const target = join(dest, f.name);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, data.subarray(cursor, cursor + f.size), {
          flag: "wx",
          mode: 0o600,
        });
        cursor += f.size;
        requireSafe(data[cursor++] === 10);
      }
      requireSafe(cursor === data.length);
      return scanRepository(dest, signal ? { signal } : {});
    }
    const before = await snapshot(from, "base"),
      after = await snapshot(to, "head");
    await verify();
    return {
      provenance: { ...provenance, base: from, head: to },
      entries,
      before,
      after,
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
