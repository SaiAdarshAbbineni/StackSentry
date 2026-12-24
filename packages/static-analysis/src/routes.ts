import type { SourceModule, SourceEvidence } from "./types.js";
export interface Endpoint {
  method: string;
  path: string;
  evidence: SourceEvidence[];
}
export function matchesPath(template: string, path: string) {
  const parts = template.replace(/\/$/u, "").split("/"),
    request = path.replace(/\/$/u, "").split("/");
  return (
    parts.length === request.length &&
    parts.every((p, i) =>
      p.startsWith(":")
        ? Boolean(request[i])
        : request[i]?.toLowerCase() === p.toLowerCase(),
    )
  );
}
export function expressRoutes(modules: readonly SourceModule[]) {
  const index = new Map(modules.map((m) => [m.path, m]));
  let budget = 100000;
  return (file: string, binding: string) => {
    const routes: Endpoint[] = [];
    const unknown = { complete: false, routes: [] as Endpoint[] };
    const stack = [
      {
        file,
        binding,
        prefix: "",
        proof: [] as SourceEvidence[],
        ancestors: [] as string[],
      },
    ];
    while (stack.length) {
      const task = stack.pop();
      if (!task) return unknown;
      const key = JSON.stringify([task.file, task.binding]);
      const owner = index.get(task.file);
      if (!owner || task.ancestors.includes(key) || task.ancestors.length >= 16)
        return unknown;
      for (const item of owner.server) {
        if (--budget < 0) return unknown;
        if (
          item.binding !== task.binding ||
          item.kind === "application" ||
          item.kind === "router"
        )
          continue;
        if (
          !item.path ||
          !/^\/(?:[\w.~-]+|:[a-zA-Z_]\w*)?(?:\/(?:[\w.~-]+|:[a-zA-Z_]\w*))*\/?$/u.test(
            item.path,
          ) ||
          item.path.includes("//") ||
          item.path.split("/").some((p) => p === "." || p === "..")
        )
          return unknown;
        const path = task.prefix + item.path;
        if (path.length > 512) return unknown;
        const proof = [...task.proof, item.evidence];
        if (item.kind === "route" && item.method)
          routes.push({ path, method: item.method, evidence: proof });
        else if (item.kind === "mount" && item.router) {
          let target = owner,
            name = item.router;
          if (
            !owner.server.some((s) => s.kind === "router" && s.binding === name)
          ) {
            const ref = owner.imports.find(
              (i) =>
                i.kind === "static" &&
                i.bindings.some((b) => b.local === name && !b.typeOnly),
            );
            const imported = ref?.bindings.find(
              (b) => b.local === name,
            )?.imported;
            const dest =
              ref?.resolution.status === "RESOLVED" &&
              "target" in ref.resolution &&
              ref.resolution.target
                ? index.get(ref.resolution.target)
                : undefined;
            if (
              !dest ||
              !imported ||
              !dest.declarations.some(
                (d) => d.exported && d.name === imported,
              ) ||
              !dest.server.some(
                (s) => s.kind === "router" && s.binding === imported,
              )
            )
              return unknown;
            target = dest;
            name = imported;
          }
          stack.push({
            file: target.path,
            binding: name,
            prefix: path.replace(/\/$/u, ""),
            proof,
            ancestors: [...task.ancestors, key],
          });
        } else return unknown;
      }
    }
    return { complete: true, routes };
  };
}
