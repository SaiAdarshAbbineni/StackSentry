const uuid = {
  type: "string",
  pattern: "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
};
const limit = { type: "integer", minimum: 1, maximum: 100 };
const offset = { type: "integer", minimum: 0, maximum: 100_000 };

export const idParams = {
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: uuid },
};
export const nodeParams = {
  type: "object",
  additionalProperties: false,
  required: ["id", "nodeId"],
  properties: {
    id: uuid,
    nodeId: { type: "string", minLength: 1, maxLength: 4096 },
  },
};
export const page = {
  type: "object",
  additionalProperties: false,
  properties: { limit, offset },
};
export const comparison = {
  type: "object",
  required: ["target"],
  additionalProperties: false,
  properties: {
    target: uuid,
    offset,
    limit: { type: "integer", minimum: 1, maximum: 30 },
  },
};
export const history = {
  type: "object",
  additionalProperties: false,
  properties: {
    limit,
    repositoryId: uuid,
    before: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
  },
};
export const register = {
  type: "object",
  additionalProperties: false,
  required: ["root"],
  properties: { root: { type: "string", minLength: 1, maxLength: 4096 } },
};
export const submit = {
  type: "object",
  additionalProperties: false,
  required: ["repositoryId"],
  properties: {
    repositoryId: uuid,
    mode: { type: "string", enum: ["full", "incremental"] },
    maxFiles: { type: "integer", minimum: 0, maximum: 250_000 },
    maxDepth: { type: "integer", minimum: 0, maximum: 256 },
  },
};
export const findings = {
  type: "object",
  additionalProperties: false,
  properties: {
    limit,
    offset,
    severity: { type: "string", enum: ["info", "warning", "error"] },
    certainty: { type: "string", enum: ["observed", "supported", "advisory"] },
    findingId: { type: "string", minLength: 1, maxLength: 4096 },
  },
};
export const traversal = {
  type: "object",
  additionalProperties: false,
  properties: { limit, includeTypeOnly: { type: "boolean" } },
};
