# Changelog

## 0.5.4

Antigravity single-file multi-hunk `edit_file` requests (`Path` + 2–64 `Edits` chunks with one matching absolute location and one corresponding per-chunk ACP diff preview each) can now reach one-time permission review after verifying exact chunk-to-diff correspondence against the validated workspace file. Ambiguous overlaps, missing or duplicate targets, unsupported shapes, hidden SDK-stripped fields, metadata, `rawOutput`, unsafe destinations, symlinks, hardlinks and destination or content swaps remain blocked, with file identity and correspondence rechecked before granting approval.

## 0.5.3

Single-file text replacements can now reach one-time permission review when they include a matching ACP diff preview. Conflicting targets, unexpected preview fields and malformed text remain blocked. The plugin rechecks the file identity before granting approval.
