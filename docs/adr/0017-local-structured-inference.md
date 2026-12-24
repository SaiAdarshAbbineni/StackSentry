# ADR 0017. Local structured inference and authorized comparison

**Accepted by owner on 2026-12-24, within the documented scope.** Extends ADRs 0010, 0013 and 0016.

Allow a separately selected llama.cpp adapter at literal loopback /v1/chat/completions. Keep the external HTTPS and credential requirements on hosted processing. A local daemon is trusted by the operator to keep processing on the machine. Never configure a forwarding proxy as local. A hosted adapter with relaxed URL checks would lose that separation.

Constrain local decoding to typed JSON using current citation handles. Buffer bounded SSE through the terminal marker and validate before showing text. This trades token-by-token display for protection from incomplete or fabricated citations. Poll actual job and tool state. Retry local metadata once on 503. Never automatically retry inference or expand hosted disclosure.

Let an operator select a baseline and active scan. Compare only authorized, complete snapshots of one repository. Add a counts-only row to the exact preview and bind both IDs to the preview, job and conversation. Only the active graph supplies navigable entity handles. Model-selected scan IDs would permit unintended reads.

Keep only short-lived operational metadata on jobs. Count tool requests, elapsed milliseconds, available usage and sanitized failure codes. Model names are operator-configured identifiers. Do not put secrets in them. No database migration.

## M10 hardening proposal

Route common local llama.cpp questions through the allowlisted tool interface by intent. This removes one generation round for a predictable retrieval and makes the selection an application decision. The model still explains cited data. Split multi-part responses into named fields before validating every claim. Permit one local JSON fence unwrap. Never retry invalid inference, relax validation or disclose more context to a hosted destination.

Carry explicit TCP roles and client network scope as optional static finding fields. Existing snapshots retain generic review guidance until rescanned. Keep event IDs outside runtime prompts. An authenticated local-only request can link aliased aggregates to evidence in the selected session. Hosted runtime processing remains disabled.
