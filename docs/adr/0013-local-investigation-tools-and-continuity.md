# ADR 0013. Local investigation tools and continuity

**Accepted by owner on 2026-12-24, within the documented scope.**

Opt-in loopback model adapters and mock providers can request allowlisted read-only tools through the structured JSON protocol. Resolve opaque handles in one authorized snapshot, project results, and permit at most three tool calls before a final structured answer. Hosted adapters use one request with a single-use disclosure preview for each question. A tool request from an external adapter ends that investigation without a second outbound request.

Use in-memory conversations bound to their original snapshot. Retain up to three previous user questions for context. Previous model answers do not become factual evidence and stay out of provider context. Cancellation, timed expiry and explicit deletion limit retention. SQLite persistence would require an additional privacy and retention decision.
