const { identity, evidence } = require("./client.cjs");
exports.publishProblems = async (
  v,
  problems,
  report,
  root,
  stamp,
  since,
  signal,
) => {
  const items = [],
    group = new Map();
  for (const f of report.findings) {
    const p =
      f.locations.find(
        (location) => location.file !== "stacksentry.config.json",
      ) ?? f.locations[0];
    if (!p) continue;
    let file;
    try {
      file = await evidence(root, stamp, p, since);
    } catch {
      continue;
    }
    const uri = v.Uri.file(file);
    if (
      v.workspace.textDocuments.some(
        (d) => v.Uri.file(file).fsPath === d.uri.fsPath && d.isDirty,
      )
    )
      continue;
    const position = new v.Position(p.line - 1, p.column - 1);
    const range = new v.Range(position, position);
    const d = new v.Diagnostic(
      range,
      f.rule + " · " + f.certainty + ". " + f.guidance,
      { error: 0, warning: 1, info: 2 }[f.severity],
    );
    d.source = "StackSentry";
    d.code = f.rule;
    items.push({
      label: f.rule,
      description: p.file + ":" + p.line,
      p,
      range,
    });
    if (!group.has(file)) group.set(file, [uri, []]);
    group.get(file)[1].push(d);
  }
  signal.throwIfAborted();
  if ((await identity(root)) !== stamp) throw Error();
  problems.set([...group.values()]);
  return items;
};
