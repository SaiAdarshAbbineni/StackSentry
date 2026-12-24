import { mongoose } from "./mongoose.js";
import ts from "typescript";
import type {
  ImportReference,
  SourceEvidence,
  SourceObservations,
} from "./types.js";

const methods = new Set([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);
type Evidence = (
  node: ts.Node,
  category: SourceEvidence["category"],
) => SourceEvidence;

function nameOf(node: ts.Node | undefined): string | null {
  return node &&
    ts.isIdentifier(node) &&
    /^[\p{L}\p{N}_$]{1,128}$/u.test(node.text)
    ? node.text
    : null;
}

function textOf(node: ts.Node | undefined): string | null {
  return node && ts.isStringLiteralLike(node) ? node.text : null;
}

function safeSpecifier(node: ts.Node | undefined): string | null {
  const text = textOf(node);
  return text &&
    /^(?:node:)?[\w@#./-]{1,300}$/u.test(text) &&
    !text.startsWith("/")
    ? text
    : null;
}

function routePath(text: string | null): string | null {
  return text && /^\/(?!\/)[\w./:*~-]{0,399}$/u.test(text) ? text : null;
}

function endpoint(
  text: string | null,
): { path: string; origin: string | null } | null {
  const local = routePath(text);
  if (local) return { path: local, origin: null };
  if (!text || !/^https?:\/\//iu.test(text) || text.length > 500) return null;
  try {
    const url = new URL(text);
    const path = routePath(url.pathname);
    return path && !url.username && !url.password && !url.search && !url.hash
      ? { origin: url.origin, path }
      : null;
  } catch {
    return null;
  }
}

function importBindings(
  node: ts.ImportDeclaration,
): ImportReference["bindings"] {
  const clause = node.importClause;
  const bindings: ImportReference["bindings"] = [];
  if (!clause) return bindings;
  const defaultName = nameOf(clause.name);
  if (defaultName)
    bindings.push({
      imported: "default",
      local: defaultName,
      typeOnly: clause.isTypeOnly,
    });
  const list = clause.namedBindings;
  if (list && ts.isNamespaceImport(list)) {
    const local = nameOf(list.name);
    if (local)
      bindings.push({ imported: "*", local, typeOnly: clause.isTypeOnly });
  } else if (list) {
    for (const element of list.elements) {
      const imported = nameOf(element.propertyName ?? element.name);
      const local = nameOf(element.name);
      if (imported && local)
        bindings.push({
          imported,
          local,
          typeOnly: clause.isTypeOnly || element.isTypeOnly,
        });
    }
  }
  return bindings;
}

function topLevelVariable(
  node: ts.VariableDeclaration,
  source: ts.SourceFile,
): ts.VariableStatement | null {
  const parent = node.parent.parent;
  return ts.isVariableStatement(parent) && parent.parent === source
    ? parent
    : null;
}

function objectProperty(
  node: ts.Node | undefined,
  key: string,
): ts.Expression | undefined {
  if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
  const properties = node.properties;
  if (
    properties.some(
      (property) =>
        !ts.isPropertyAssignment(property) ||
        ts.isComputedPropertyName(property.name),
    )
  )
    return undefined;
  const matches = properties.filter(
    (property) =>
      ts.isPropertyAssignment(property) &&
      (nameOf(property.name) ?? textOf(property.name)) === key,
  );
  const property = matches[0];
  return matches.length === 1 && property && ts.isPropertyAssignment(property)
    ? property.initializer
    : undefined;
}

export function extract(
  source: ts.SourceFile,
  nodes: readonly ts.Node[],
): SourceObservations {
  const result: SourceObservations = {
    path: source.fileName,
    declarationFile: source.isDeclarationFile,
    imports: [],
    exports: [],
    declarations: [],
    server: [],
    clients: [],
    configuration: [],
  };
  const evidence: Evidence = (node, category) => {
    const start = source.getLineAndCharacterOfPosition(node.getStart(source));
    const end = source.getLineAndCharacterOfPosition(node.getEnd());
    return {
      file: source.fileName,
      start: { line: start.line + 1, column: start.character + 1 },
      end: { line: end.line + 1, column: end.character + 1 },
      category,
      method: "typescript-ast",
    };
  };
  const bindingCounts = new Map<string, number>();
  for (const node of nodes) {
    if (
      ts.isVariableDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isBindingElement(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isClassDeclaration(node) ||
      ts.isClassExpression(node) ||
      ts.isImportClause(node) ||
      ts.isNamespaceImport(node) ||
      ts.isImportSpecifier(node)
    ) {
      const name = nameOf(node.name);
      if (name) bindingCounts.set(name, (bindingCounts.get(name) ?? 0) + 1);
    }
  }
  const unique = (name: string) => bindingCounts.get(name) === 1;
  const unbound = (name: string) => !bindingCounts.has(name);
  const express = new Map<string, "application" | "router">();
  const axios = new Set<string>();
  const instances = new Map<string, { origin: string; path: string }>();
  const vite = new Set<string>();
  const servers = new Map<string, "application" | "router">();
  const numericConstants = new Map<string, ts.NumericLiteral>();
  for (const node of source.statements) {
    if (ts.isImportDeclaration(node)) {
      const target = safeSpecifier(node.moduleSpecifier);
      for (const binding of importBindings(node)) {
        if (binding.typeOnly || !unique(binding.local)) continue;
        if (target === "express" && binding.imported === "default")
          express.set(binding.local, "application");
        if (target === "express" && binding.imported === "Router")
          express.set(binding.local, "router");
        if (target === "axios" && binding.imported === "default")
          axios.add(binding.local);
        if (target === "vite" && binding.imported === "defineConfig")
          vite.add(binding.local);
      }
    }
    if (
      ts.isVariableStatement(node) &&
      (node.declarationList.flags & ts.NodeFlags.Const) !== 0
    ) {
      for (const declaration of node.declarationList.declarations) {
        const name = nameOf(declaration.name);
        const call = declaration.initializer;
        if (name && unique(name) && call && ts.isNumericLiteral(call))
          numericConstants.set(name, call);
        if (!name || !unique(name) || !call || !ts.isCallExpression(call))
          continue;
        const direct = nameOf(call.expression);
        if (
          direct === "require" &&
          unbound(direct) &&
          textOf(call.arguments[0]) === "express"
        ) {
          express.set(name, "application");
          continue;
        }
        if (
          ts.isPropertyAccessExpression(call.expression) &&
          call.expression.name.text === "create" &&
          axios.has(nameOf(call.expression.expression) ?? "")
        ) {
          const base = endpoint(
            textOf(objectProperty(call.arguments[0], "baseURL")),
          );
          if (base?.origin)
            instances.set(name, { origin: base.origin, path: base.path });
        }
        let kind = direct ? express.get(direct) : undefined;
        if (
          ts.isPropertyAccessExpression(call.expression) &&
          call.expression.name.text === "Router" &&
          express.get(nameOf(call.expression.expression) ?? "") ===
            "application"
        )
          kind = "router";
        if (kind && !source.isDeclarationFile) {
          servers.set(name, kind);
          result.server.push({
            kind,
            binding: name,
            evidence: evidence(declaration, "server"),
          });
        }
      }
    }
  }
  if (/(?:^|\/)vite\.config\.(?:[cm]?[jt]s)$/iu.test(source.fileName)) {
    const exports = source.statements.filter(ts.isExportAssignment);
    const configured =
      exports.length === 1 ? exports[0]?.expression : undefined;
    const config =
      configured &&
      ts.isCallExpression(configured) &&
      vite.has(nameOf(configured.expression) ?? "")
        ? configured.arguments[0]
        : configured;
    const proxy = objectProperty(objectProperty(config, "server"), "proxy");
    if (
      proxy &&
      ts.isObjectLiteralExpression(proxy) &&
      proxy.properties.length <= 32 &&
      proxy.properties.every(ts.isPropertyAssignment)
    ) {
      for (const property of proxy.properties) {
        const target =
          textOf(property.initializer) ??
          textOf(objectProperty(property.initializer, "target"));
        const parsed = endpoint(target);
        if (parsed?.origin)
          result.configuration.push({
            kind: "vite-proxy",
            origin: parsed.origin,
            evidence: evidence(property, "configuration"),
          });
      }
    }
  }

  function addImport(
    node: ts.Node,
    kind: ImportReference["kind"],
    value: ts.Node | undefined,
    typeOnly: boolean,
    bindings: ImportReference["bindings"] = [],
  ): void {
    const specifier = safeSpecifier(value);
    result.imports.push({
      kind,
      specifier,
      typeOnly,
      bindings,
      evidence: evidence(node, "import"),
    });
  }

  for (const node of nodes) {
    if (ts.isImportDeclaration(node)) {
      const bindings = importBindings(node);
      addImport(
        node,
        "static",
        node.moduleSpecifier,
        (node.importClause?.isTypeOnly ?? false) ||
          (bindings.length !== 0 &&
            bindings.every((binding) => binding.typeOnly)),
        bindings,
      );
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const local = nameOf(node.name);
      addImport(
        node,
        "require",
        node.moduleReference.expression,
        node.isTypeOnly,
        local ? [{ imported: "*", local, typeOnly: node.isTypeOnly }] : [],
      );
    } else if (ts.isExportDeclaration(node)) {
      const clause = node.exportClause;
      const typeOnly =
        node.isTypeOnly ||
        Boolean(
          clause &&
          ts.isNamedExports(clause) &&
          clause.elements.length > 0 &&
          clause.elements.every((element) => element.isTypeOnly),
        );
      if (node.moduleSpecifier)
        addImport(
          node,
          "re-export",
          node.moduleSpecifier,
          typeOnly,
          clause && ts.isNamedExports(clause)
            ? clause.elements.map((e) => ({
                imported: nameOf(e.propertyName ?? e.name) ?? "",
                local: nameOf(e.name) ?? "",
                typeOnly: e.isTypeOnly || node.isTypeOnly,
              }))
            : clause
              ? [{ imported: "*", local: clause.name.text, typeOnly }]
              : [],
        );
      const kind = node.moduleSpecifier ? "re-export" : "named";
      if (clause && ts.isNamedExports(clause)) {
        for (const element of clause.elements) {
          const name = nameOf(element.name);
          if (name)
            result.exports.push({
              name,
              kind,
              typeOnly: node.isTypeOnly || element.isTypeOnly,
              evidence: evidence(element, "export"),
            });
        }
      } else {
        const name = clause ? nameOf(clause.name) : "*";
        if (name)
          result.exports.push({
            name,
            kind,
            typeOnly,
            evidence: evidence(node, "export"),
          });
      }
    } else if (ts.isExportAssignment(node)) {
      result.exports.push({
        name: "default",
        kind: node.isExportEquals ? "commonjs" : "default",
        typeOnly: false,
        evidence: evidence(node, "export"),
      });
    } else if (ts.isCallExpression(node)) {
      const direct = nameOf(node.expression);
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword)
        addImport(node, "dynamic", node.arguments[0], false);
      if (direct === "require" && unbound(direct))
        addImport(node, "require", node.arguments[0], false);
      if (!source.isDeclarationFile && direct === "fetch" && unbound(direct)) {
        const target = endpoint(textOf(node.arguments[0]));
        const method =
          node.arguments.length === 1
            ? "GET"
            : (textOf(
                objectProperty(node.arguments[1], "method"),
              )?.toUpperCase() ?? null);
        if (target)
          result.clients.push({
            client: "fetch",
            ...target,
            method: method && methods.has(method) ? method : null,
            evidence: evidence(node, "client"),
          });
      }
      if (
        !source.isDeclarationFile &&
        ts.isElementAccessExpression(node.expression)
      ) {
        const receiver = nameOf(node.expression.expression);
        if (receiver && servers.has(receiver))
          result.server.push({
            kind: "unresolved-routing",
            binding: receiver,
            evidence: evidence(node, "server"),
          });
      }
      if (
        !source.isDeclarationFile &&
        ts.isPropertyAccessExpression(node.expression)
      ) {
        const receiver = nameOf(node.expression.expression);
        const member = node.expression.name.text;
        const method = member.toUpperCase();
        if (receiver && servers.has(receiver)) {
          const unconditional =
            ts.isExpressionStatement(node.parent) &&
            node.parent.parent === source &&
            !node.questionDotToken &&
            !node.expression.questionDotToken;
          const route = unconditional
            ? routePath(textOf(node.arguments[0]))
            : null;
          const router = nameOf(node.arguments[1]);
          if (methods.has(method) && route && node.arguments.length >= 2) {
            result.server.push({
              kind: "route",
              binding: receiver,
              method,
              path: route,
              evidence: evidence(node, "server"),
            });
          } else if (
            member === "use" &&
            route &&
            router &&
            node.arguments.length === 2 &&
            unique(router)
          ) {
            result.server.push({
              kind: "mount",
              binding: receiver,
              path: route,
              router,
              evidence: evidence(node, "server"),
            });
          } else if (
            methods.has(method) ||
            member === "use" ||
            member === "all" ||
            member === "route"
          ) {
            result.server.push({
              kind: "unresolved-routing",
              binding: receiver,
              evidence: evidence(node, "server"),
            });
          } else if (
            member === "listen" &&
            servers.get(receiver) === "application"
          ) {
            const argument = node.arguments[0];
            const candidate = numericConstants.get(nameOf(argument) ?? "");
            const constant =
              candidate && candidate.pos < node.pos ? candidate : undefined;
            const port = constant
              ? Number(constant.text)
              : argument && ts.isNumericLiteral(argument)
                ? Number(argument.text)
                : 0;
            if (Number.isInteger(port) && port > 0 && port <= 65535) {
              const explicit = node.arguments[1];
              const address = textOf(explicit);
              const host = ["localhost", "127.0.0.1", "::1"].includes(
                address ?? "",
              )
                ? ("loopback" as const)
                : ["0.0.0.0", "::"].includes(address ?? "")
                  ? ("all-interfaces" as const)
                  : explicit &&
                      !ts.isArrowFunction(explicit) &&
                      !ts.isFunctionExpression(explicit)
                    ? ("unsupported" as const)
                    : undefined;
              result.configuration.push({
                kind: "listen-port",
                binding: receiver,
                port,
                ...(host ? { host } : {}),
                ...(constant
                  ? { constant: evidence(constant, "configuration") }
                  : {}),
                ...(!ts.isExpressionStatement(node.parent) ||
                node.parent.parent !== source ||
                node.questionDotToken ||
                node.expression.questionDotToken
                  ? { conditional: true as const }
                  : {}),
                evidence: evidence(node, "configuration"),
              });
            } else {
              const expression =
                argument &&
                ts.isCallExpression(argument) &&
                nameOf(argument.expression) === "Number" &&
                unbound("Number") &&
                argument.arguments.length === 1
                  ? argument.arguments[0]
                  : argument;
              const variable =
                expression &&
                ts.isPropertyAccessExpression(expression) &&
                ts.isPropertyAccessExpression(expression.expression) &&
                nameOf(expression.expression.expression) === "process" &&
                expression.expression.name.text === "env" &&
                /^[A-Za-z_]\w{0,127}$/u.test(expression.name.text)
                  ? expression.name.text
                  : undefined;
              result.configuration.push({
                kind: "listen-unresolved",
                binding: receiver,
                ...(variable && unbound("process") ? { variable } : {}),
                evidence: evidence(node, "configuration"),
              });
            }
          }
        }
        const baseClient = receiver ? instances.get(receiver) : undefined;
        if (baseClient && methods.has(method) && node.arguments.length === 1) {
          const suffix = routePath(textOf(node.arguments[0]));
          if (suffix)
            result.clients.push({
              client: "axios",
              origin: baseClient.origin,
              path: baseClient.path.replace(/\/$/u, "") + suffix,
              method,
              evidence: evidence(node, "client"),
            });
        }
        if (receiver && axios.has(receiver)) {
          const target = endpoint(textOf(node.arguments[0]));
          if (methods.has(method) && target)
            result.clients.push({
              client: "axios",
              method,
              ...target,
              evidence: evidence(node, "client"),
            });
          if (member === "create") {
            const base = endpoint(
              textOf(objectProperty(node.arguments[0], "baseURL")),
            );
            if (base?.origin)
              result.configuration.push({
                kind: "base-url",
                origin: base.origin,
                evidence: evidence(node, "configuration"),
              });
          }
        }
      }
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left)
    ) {
      const left = node.left;
      const bare = nameOf(left.expression);
      const moduleExports =
        ts.isPropertyAccessExpression(left.expression) &&
        nameOf(left.expression.expression) === "module" &&
        left.expression.name.text === "exports" &&
        unbound("module");
      if (
        (bare === "exports" && unbound("exports")) ||
        moduleExports ||
        (bare === "module" && left.name.text === "exports" && unbound("module"))
      ) {
        const name = bare === "module" ? "default" : nameOf(left.name);
        if (name)
          result.exports.push({
            name,
            kind: "commonjs",
            typeOnly: false,
            evidence: evidence(node, "export"),
          });
      }
    }

    if (
      !source.isDeclarationFile &&
      (ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)) &&
      ts.isPropertyAccessExpression(node.expression) &&
      nameOf(node.expression.expression) === "process" &&
      node.expression.name.text === "env" &&
      unbound("process")
    ) {
      const name = ts.isPropertyAccessExpression(node)
        ? nameOf(node.name)
        : textOf(node.argumentExpression);
      if (name && /^[A-Za-z_][\w]{0,127}$/u.test(name))
        result.configuration.push({
          kind: "environment",
          name,
          evidence: evidence(node, "configuration"),
        });
    }

    const kind = ts.isFunctionDeclaration(node)
      ? "function"
      : ts.isClassDeclaration(node)
        ? "class"
        : ts.isInterfaceDeclaration(node)
          ? "interface"
          : ts.isTypeAliasDeclaration(node)
            ? "type"
            : ts.isVariableDeclaration(node)
              ? "variable"
              : ts.isMethodDeclaration(node)
                ? "method"
                : null;
    if (kind) {
      const named = node as ts.NamedDeclaration;
      const modifierNode = ts.isVariableDeclaration(node)
        ? topLevelVariable(node, source)
        : node;
      if (
        !modifierNode ||
        (modifierNode.parent !== source &&
          !(kind === "method" && modifierNode.parent.parent === source))
      )
        continue;
      const modifiers = ts.canHaveModifiers(modifierNode)
        ? ts.getModifiers(modifierNode)
        : undefined;
      const exported =
        modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
        ) ?? false;
      const defaultExport =
        modifiers?.some(
          (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword,
        ) ?? false;
      const name = nameOf(named.name);
      if (name)
        result.declarations.push({
          name,
          kind,
          exported,
          evidence: evidence(node, "declaration"),
        });
      if (exported && (defaultExport || name)) {
        result.exports.push({
          name: defaultExport ? "default" : (name ?? "default"),
          kind: defaultExport ? "default" : "named",
          typeOnly: kind === "interface" || kind === "type",
          evidence: evidence(node, "export"),
        });
      }
    }
  }
  const bound = new Set(
    result.imports
      .filter((i) => i.kind === "static")
      .flatMap((i) => i.bindings.map((b) => b.local)),
  );
  for (const node of nodes) {
    if (!ts.isIdentifier(node) || !bound.has(node.text) || !unique(node.text))
      continue;
    const parent = node.parent;
    const member =
      ts.isPropertyAccessExpression(parent) && parent.expression === node
        ? nameOf(parent.name)
        : null;
    const ref = member ? parent : node;
    const call =
      ts.isCallExpression(ref.parent) && ref.parent.expression === ref;
    if (
      call ||
      member ||
      (ts.isTypeReferenceNode(parent) && parent.typeName === node)
    )
      (result.uses ??= []).push({
        local: node.text,
        member,
        call,
        evidence: evidence(node, "import"),
      });
  }
  if (result.imports.some((i) => i.specifier === "mongoose")) {
    result.database = mongoose.extract(source, nodes, unique, (n) =>
      evidence(n, "declaration"),
    );
  }
  return result;
}
