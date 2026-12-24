const v = require("vscode");
const path = require("node:path");
const { client, identity, evidence, poll, origin } = require("./client.cjs");
const { publishProblems } = require("./problems.cjs");
// VS Code returns a lowercase drive letter even when realpath uses uppercase.
const localPath = (uri) =>
  process.platform === "win32"
    ? uri.fsPath.replace(/^[a-z](?=:)/u, (c) => c.toUpperCase())
    : uri.fsPath;
let active;
exports.deactivate = () => active?.abort();
exports.activate = (context) => {
  const problems = v.languages.createDiagnosticCollection("StackSentry");
  const output = v.window.createOutputChannel("StackSentry");
  const key = "local-token";
  let current;
  const clear = () => {
    current = undefined;
    problems.clear();
  };
  context.subscriptions.push(
    output,
    problems,
    v.workspace.onDidChangeWorkspaceFolders(() => {
      active?.abort();
      clear();
    }),
    v.workspace.onDidSaveTextDocument(clear),
  );
  async function consent(text) {
    return (
      (await v.window.showWarningMessage(
        text,
        { modal: true },
        "Authorize",
      )) === "Authorize"
    );
  }
  async function run(action, signal, notify) {
    if (!v.workspace.isTrusted || v.env.remoteName) return;
    if (action === "disconnect") {
      clear();
      await context.secrets.delete(key);
      return;
    }
    if (action === "dashboard") return v.env.openExternal(v.Uri.parse(origin));
    const folders = v.workspace.workspaceFolders;
    const folder =
      folders?.length === 1
        ? folders[0]
        : await v.window.showWorkspaceFolderPick();
    if (!folder || folder.uri.scheme !== "file") return;
    const root = localPath(folder.uri),
      stamp = await identity(root);
    if (
      action === "scan" &&
      !(await consent(
        "Analyze saved files in " +
          root +
          " and retain a snapshot in the local service?",
      ))
    )
      return;
    let token = await context.secrets.get(key);
    if (!token) {
      token = await v.window.showInputBox({
        password: true,
        prompt: "Bearer token for " + origin,
        ignoreFocusOut: true,
      });
      if (!token) return;
      const test = client(token);
      await test("/ai/configuration", undefined, signal);
      await context.secrets.store(key, token);
    }
    const api = client(token);
    if (action === "scan") {
      clear();
      const since = Date.now();
      const repo = await api("/repositories", { root }, signal);
      if (repo.root !== root || (await identity(root)) !== stamp) throw Error();
      const job = await api("/scans", { repositoryId: repo.id }, signal);
      await poll(api, "/scans/" + job.id, signal, notify);
      const report = await api(
        "/scans/" + job.id + "/review",
        undefined,
        signal,
      );
      const items = await publishProblems(
        v,
        problems,
        report,
        root,
        stamp,
        since,
        signal,
      );
      current = { id: job.id, root, stamp, items, since };
      return void v.window.showInformationMessage(
        "StackSentry " +
          report.coverage +
          " · " +
          items.length +
          " located of " +
          report.findings.length +
          " findings",
      );
    }
    if (current?.root !== root || current.stamp !== stamp) throw Error();
    const { id, items, since } = current;
    const review = "/scans/" + id + "/review";
    if (action === "impact") {
      const editor = v.window.activeTextEditor;
      if (
        !editor ||
        editor.document.isDirty ||
        editor.document.uri.scheme !== "file" ||
        !/\.[cm]?[jt]sx?$/iu.test(editor.document.uri.fsPath)
      )
        return void v.window.showWarningMessage(
          "Open a saved JavaScript or TypeScript module in the scanned folder for impact analysis.",
        );
      const file = path
        .relative(root, editor.document.uri.fsPath)
        .split(path.sep)
        .join("/");
      await evidence(root, stamp, { file, line: 1, column: 1 }, since);
      const result = await api(
        review + "?file=" + encodeURIComponent(file),
        undefined,
        signal,
      );
      output.appendLine(
        "Potential impact (" +
          result.coverage +
          ")\n" +
          JSON.stringify(result.impacts, null, 2),
      );
      output.show();
    } else if (action === "evidence") {
      const item = await v.window.showQuickPick(items, {
        matchOnDescription: true,
        placeHolder:
          "Match a dashboard rule and relative source location. Only the latest saved scan can open.",
      });
      if (!item) return;
      const latest = await api(review, undefined, signal);
      if (
        current?.id !== id ||
        !latest.findings.some(
          (f) =>
            f.rule === item.label &&
            f.locations.some(
              (p) =>
                p.file === item.p.file &&
                p.line === item.p.line &&
                p.column === item.p.column,
            ),
        )
      )
        throw Error();
      const file = await evidence(root, stamp, item.p, since);
      if (
        v.workspace.textDocuments.some(
          (d) => localPath(d.uri) === file && d.isDirty,
        )
      )
        throw Error();
      signal.throwIfAborted();
      if (current?.id !== id || !v.workspace.isTrusted) throw Error();
      await v.window.showTextDocument(v.Uri.file(file), {
        selection: item.range,
        preview: true,
      });
    } else {
      const config = await api("/ai/configuration", undefined, signal);
      if (!config.enabled || config.externalDisclosureRequired)
        return void v.window.showWarningMessage(
          "Configure a local model or use dashboard disclosure approval for hosted inference.",
        );
      const question = await v.window.showInputBox({
        prompt: "Ask about this scan. Do not include secrets.",
      });
      if (
        !question ||
        !(await consent(
          "Send this question and bounded scan evidence to the configured local or offline provider?",
        ))
      )
        return;
      await api(review, undefined, signal);
      const job = await api(
        "/ai/investigations",
        { scanId: id, category: "overview", question },
        signal,
      );
      const result = await poll(
        api,
        "/ai/investigations/" + job.id,
        signal,
        notify,
      );
      output.appendLine(
        "Advisory · " +
          result.telemetry.provider +
          "\n" +
          JSON.stringify(result.result, null, 2),
      );
      output.show();
    }
  }
  for (const action of [
    "scan",
    "impact",
    "dashboard",
    "evidence",
    "investigate",
    "disconnect",
  ])
    context.subscriptions.push(
      v.commands.registerCommand("stacksentry." + action, async () => {
        if (active)
          return void v.window.showInformationMessage(
            "Finish or cancel the current StackSentry operation.",
          );
        const ctrl = (active = new AbortController());
        try {
          await v.window.withProgress(
            {
              location: v.ProgressLocation.Notification,
              title: "StackSentry",
              cancellable: true,
            },
            async (progress, cancel) => {
              const sub = cancel.onCancellationRequested(() => ctrl.abort());
              try {
                await run(action, ctrl.signal, (message) =>
                  progress.report({ message }),
                );
              } finally {
                sub.dispose();
              }
            },
          );
        } catch {
          clear();
          if (!ctrl.signal.aborted)
            v.window.showErrorMessage(
              "Check the local service, token and allowed roots. Save files and run StackSentry: Scan again. Use Disconnect to reset the token.",
            );
        } finally {
          active = undefined;
        }
      }),
    );
};
