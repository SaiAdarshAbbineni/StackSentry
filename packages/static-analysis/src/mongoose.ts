import ts from "typescript";
import type { SourceEvidence, SourceObservations } from "./types.js";

export interface BuiltInAdapter {
  name: string;
  version: 1;
  extract(
    source: ts.SourceFile,
    nodes: readonly ts.Node[],
    unique: (name: string) => boolean,
    proof: (node: ts.Node) => SourceEvidence,
  ): NonNullable<SourceObservations["database"]>;
}
function identifier(node?: ts.Node) {
  return node && ts.isIdentifier(node) ? node.text : undefined;
}
function literal(node?: ts.Node) {
  return node &&
    ts.isStringLiteral(node) &&
    /^[A-Za-z_]\w{0,79}$/u.test(node.text)
    ? node.text
    : undefined;
}
export const mongoose: BuiltInAdapter = {
  name: "mongoose",
  version: 1,
  extract(source, nodes, unique, proof) {
    const result: NonNullable<SourceObservations["database"]> = [];
    const owners = new Set<string>(),
      schemas = new Map<string, ts.Node[]>(),
      models = new Map<string, string>();
    for (const stmt of source.statements) {
      if (
        ts.isImportDeclaration(stmt) &&
        ts.isStringLiteral(stmt.moduleSpecifier) &&
        stmt.moduleSpecifier.text === "mongoose" &&
        !stmt.importClause?.isTypeOnly
      ) {
        const owner = identifier(stmt.importClause?.name);
        if (owner && unique(owner)) owners.add(owner);
        else
          result.push({
            kind: "unsupported",
            name: "mongoose",
            detail: "binding",
            evidence: proof(stmt),
          });
      }
    }
    if (!owners.size) return result;
    for (const stmt of source.statements) {
      if (
        !ts.isVariableStatement(stmt) ||
        !(stmt.declarationList.flags & ts.NodeFlags.Const)
      )
        continue;
      for (const d of stmt.declarationList.declarations) {
        const local = identifier(d.name),
          init = d.initializer;
        if (
          !local ||
          !unique(local) ||
          !init ||
          (!ts.isNewExpression(init) && !ts.isCallExpression(init)) ||
          !ts.isPropertyAccessExpression(init.expression) ||
          !owners.has(identifier(init.expression.expression) ?? "")
        )
          continue;
        const first = init.arguments?.[0];
        if (
          init.expression.name.text === "Schema" &&
          first &&
          ts.isObjectLiteralExpression(first)
        ) {
          schemas.set(
            local,
            first.properties.flatMap((field) => {
              if (
                !ts.isPropertyAssignment(field) ||
                !ts.isObjectLiteralExpression(field.initializer)
              )
                return [];
              return field.initializer.properties.flatMap((p) =>
                ts.isPropertyAssignment(p) && identifier(p.name) === "ref"
                  ? [p.initializer]
                  : [],
              );
            }),
          );
        }
        if (init.expression.name.text === "model") {
          const model = literal(first),
            refs = schemas.get(identifier(init.arguments?.[1]) ?? "");
          if (!model || !refs) {
            result.push({
              kind: "unsupported",
              name: "mongoose",
              detail: "dynamic model",
              evidence: proof(d),
            });
            continue;
          }
          models.set(local, model);
          result.push({
            kind: "model",
            name: model,
            detail: "",
            evidence: proof(d),
          });
          if (result.length + refs.length > 2048) {
            result.push({
              kind: "unsupported",
              name: model,
              detail: "relationship limit",
              evidence: proof(d),
            });
            return result;
          }
          for (const ref of refs)
            result.push({
              kind: literal(ref) ? "relation" : "unsupported",
              name: model,
              detail: literal(ref) ?? "dynamic relationship",
              evidence: proof(ref),
            });
        }
      }
    }
    for (const n of nodes) {
      if (
        !ts.isCallExpression(n) ||
        !ts.isPropertyAccessExpression(n.expression)
      )
        continue;
      const model = models.get(identifier(n.expression.expression) ?? ""),
        op = n.expression.name.text;
      if (
        model &&
        [
          "find",
          "findOne",
          "findById",
          "create",
          "updateOne",
          "deleteOne",
        ].includes(op)
      )
        result.push({
          kind: "operation",
          name: model,
          detail: op,
          evidence: proof(n),
        });
    }
    return result;
  },
};
