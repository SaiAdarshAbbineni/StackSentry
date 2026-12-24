# Static observation contract v1

## Module and symbol scope

Use only the discovered inventory and core's bounded reader. Resolve relative references, extension substitutions, directory indices, nearest ancestor tsconfig.json, local relative JSON inheritance, baseUrl and exact or single-star paths. Multiple matching candidates remain AMBIGUOUS. A matched alias without a supported file is UNSUPPORTED. A missing relative file in complete inventory can be UNRESOLVED. Node built-ins and declared third-party package references appear as EXTERNAL in advanced rows. No package installation, module execution, external extends, plugins or external compiler host.

Workspace identity follows the existing package inventory. Exact exports and subpaths support relative files and flat import, require and default conditions. Literal dynamic imports select import. Literal require and static imports in .cts or .cjs select require. This is a syntax approximation. Node package type inference, custom conditions, wildcard exports, typesVersions, references, include/exclude membership and bundler rewrites are outside scope. An entry without an exports map can resolve to the package only. A computed import cannot establish a target.

The TypeScript adapter observes declarations, class and interface names, types, default exports, aliases, named and star forwarding, direct use of imported names and namespace members. Unresolved cycles and competing definitions yield no certain call edge. The graph represents import bindings and selected calls. It cannot prove invocation, authentication, type compatibility or dispatch. CommonJS destructuring, inferred aliases and arbitrary reference flow are unsupported.

## Adapter boundaries

- Express v1 recognizes supported literal registrations on a uniquely bound application or router. Mounted routers may be local or directly named exports from a resolved module. Simple whole-segment parameters match nonempty segments. The explicit endpoint policy compares the entire template including parameter names and mount prefixes. Unsupported dynamic registrations, cycles, optional or wildcard patterns suppress closed-route conclusions. Arbitrary middleware, generated routes and default-imported routers are outside scope.
- Fetch and Axios use literal request paths. A unique const Axios instance with a literal absolute baseURL can supply a prefix for a single-argument method call. Relative requests without an origin stay unbound. No validation of headers, response schemas, proxies or interceptors.
- Mongoose v1 uses a unique default import, top-level const schema object and model with literal name. Direct field objects may contain a literal ref. Recognized operations are find, findOne, findById, create, updateOne and deleteOne. The model's declaring module owns the evidence. Unique name matching establishes a potential relationship only. Database connectivity, credentials, actual queries, population semantics, alternate clients and runtime schema mutation remain unknown.
- Express and Mongoose are built in. Fastify, Next.js, React, NestJS, Prisma, Sequelize and Drizzle have no equivalent M13 adapters. A dependency alone cannot establish their runtime use. Never load target plugins.
- Compose observations preserve individual service dependency, build, network, host and container roles. An optional environment-name projection requires exactly one complete base and one matching override in the same directory, existing services and only scalar environment mappings in the override. Merge declared keys by union, retaining a repeated name once. Never retain values or infer active precedence. Unsupported overrides remain separate declarations. No effective deployment, interpolation, profile selection or runtime connectivity claim.

## Governance

Opt in with enabled true in stacksentry.config.json. The optional governance object accepts version 1 and at most 64 rules. Each rule needs a scope, target, severity (info, warning or error) and short rationale. The optional suppress object requires a reason and allows an inclusive UTC date in until. Use letters, digits, spaces, underscores, periods, commas and hyphens in rationale and reason. Explanations stay in the policy file. Expired suppressions no longer hide violations on a fresh scan. Stored history stays unchanged.

| Rule               | Scope             | Target                                        |
| ------------------ | ----------------- | --------------------------------------------- |
| forbid-package     | Workspace package | Forbidden package                             |
| allow-package-only | Workspace package | Sole allowed workspace destination            |
| forbid-layer       | Source directory  | Forbidden destination directory               |
| forbid-service     | Origin service    | Forbidden declared destination service        |
| forbid-cycle       | Source module     | self                                          |
| require-endpoint   | Express module    | Exact method and registered path template     |
| require-variable   | Source module     | Required uppercase environment reference name |

Policies compare observations. The variable rule checks static references and complements the existing closed environmentContracts declaration list. It cannot prove provisioning. Missing or incomplete route observations suppress endpoint absence findings. Package and layer rules check direct dependencies. Governance produces system findings and does not change the existing CLI exit-code contract.

## Correction review

ADR 0019 authorizes only the existing isolated Compose port correction. Each additional strategy below would require verified scan fingerprints for every participating file, exact preview and consent, isolated rescan and rollback of unchanged transaction-owned inputs. All remain advisory.

| Candidate         | Required evidence and proposed edit                                                          | Why withheld and what verification would require                                                                        |
| ----------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Internal hostname | Explicit container pair, common private network and one host literal. Replace hostname only. | DNS aliases or proxies may be intentional. Confirm effective DNS and rescan the service relationship.                   |
| Client origin     | Explicit browser contract and unique published binding. Replace a literal origin only.       | Reverse proxies and deployment environments can change the correct origin. Confirm the client environment and endpoint. |
| Relative import   | Missing literal and one inventoried export with compatible bindings. Replace specifier only. | A unique filename cannot establish intent. Verify exports, types and downstream graph.                                  |
| HTTP method       | Owner-approved contract, exact route and static client call. Replace method only.            | Request semantics and body expectations can change. Require explicit API ownership and separate behavioral validation.  |

A finding, AI response or unique lexical match never authorizes a source edit.
