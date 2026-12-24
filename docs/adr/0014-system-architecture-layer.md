# ADR 0014. Additive system architecture layer

**Accepted by owner on 2026-12-24, within the documented scope.**

Keep version 1 of the detailed source graph and add an optional, independently versioned system projection to the scan and persisted snapshot. Keep new diagnostic evidence and identity within that projection. Historical scans retain their detailed graph. Compare system claims only when both stored projections are compatible and complete.

Project observed package and module structure, recognize application groupings when a literal application listen call is present, and retain separately declared deployments and services. Keep uncertainty on associations rather than promoting static inputs into runtime facts.

Pin `yaml` 2.9.1 in core. Its parser and composer expose structural nodes and character offsets without a configuration runtime. Bound the concrete syntax tree before composition. The parser's Node requirement is compatible with the existing Node 22 line. A handwritten YAML parser would duplicate syntax and source-coordinate handling. Shelling out to Docker would add execution and network capabilities beyond static analysis. [YAML API documentation](https://eemeli.org/yaml/)

System policies begin with exact package names and a bounded explicit JSON configuration. The same opt-in file can define closed sets of variable names for exact source modules. A finding can cite an observed name outside its set. Contract entries neither select additional files for analysis nor determine environment values. The existing CLI exit behavior is preserved by default. The separate `--fail-on-policy` option lets an operator fail on exact package-policy violations or invalid policy configuration.
