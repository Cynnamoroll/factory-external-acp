# Changelog

## 0.5.5 (Release Candidate)

Release candidate; pending verification, packaging and release.

- Added optional allowlisted Antigravity denial classification (`check` for the first failing recognition or eligibility validation, and fixed opaque `editShape` codes `s0`–`s5` only for non-cancelled Antigravity `edit` denials with `request_unrecognized` / `unrecognized_file_fields`) on terminal MCP `deniedActions` and anonymized saved `deniedActions` (`action: "Denied action"`), with provider, reason and action filtering on output, save and reload while preserving legacy records and keeping live polling, `permissionDiagnostics`, `runSignals`, run lists and activity logs aggregate-only and free of raw request data.
- Prioritized verified Antigravity denial checks into existing terminal `file_shape`, `file_content` and `file_location` diagnostic categories and distinguished recognized single-file replacements only in eligible audited terminal evidence, without changing review policy, eligibility, authorization or privacy boundaries.
- Exposed the startup SHA-256 digest of the loaded MCP server entry module as `serverSha256` (`null` if unavailable) in `harness_list` to verify a running server against a clean public build without private state.

## 0.5.4

Antigravity single-file multi-hunk `edit_file` requests (`Path` + 2–64 `Edits` chunks with one matching absolute location and one corresponding per-chunk ACP diff preview each) can now reach one-time permission review after verifying exact chunk-to-diff correspondence against the validated workspace file. Ambiguous overlaps, missing or duplicate targets, unsupported shapes, hidden SDK-stripped fields, metadata, `rawOutput`, unsafe destinations, symlinks, hardlinks and destination or content swaps remain blocked, with file identity and correspondence rechecked before granting approval.

## 0.5.3

Single-file text replacements can now reach one-time permission review when they include a matching ACP diff preview. Conflicting targets, unexpected preview fields and malformed text remain blocked. The plugin rechecks the file identity before granting approval.
