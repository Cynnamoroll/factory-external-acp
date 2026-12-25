# Factory External ACP reference

## Update an existing installation

With the new release at the registered local path, refresh the user installation:

```sh
droid plugin marketplace update factory-external-acp
droid plugin update factory-external-acp@factory-external-acp --scope user
```

Check `droid plugin list --scope user` and `droid mcp list`. Start a fresh session.

`harness_list` reports `serverSha256`, the SHA-256 digest of the loaded MCP server entry module captured once at startup (`null` if unavailable). A running server keeps reporting its startup digest even if the bundle is later replaced on disk. To run a clean public build parity check without private state, compare the installed `plugin/` file lists, file modes and SHA-256 hashes against the freshly built checkout, then call `harness_list` from a fresh session and confirm `serverSha256` matches the installed `plugin/bin/mcp-server.mjs` digest.

## Choosing an agent

Discovery is offline and checks normal user-managed installations on Omarchy or PATH. Eligibility uses protocol and capability compatibility, not exact client-version pins. Older, newer and prerelease versions may qualify; the actual detected version is reported. Antigravity 1.5.29, unified Grok Build 2.0.15 and Codex 0.177.3 are historical validation baselines, not an allowlist. No automatic updates. Discovery checks command help, not account access or a live turn. ACP v1 and required session, model, effort and safety controls must still be verified before work. Only installed, ACP-ready providers appear. If none qualify, Droid says “No supported ACP harnesses are available.” It never defaults to Grok or Codex.

- `[Antigravity]`: `/harness antigravity Fix the parser` uses `agy acp` (Agent Client Protocol).
- `[Grok]`: `/harness grok Add parser tests` uses the unified Grok Build CLI. Grok has no mode selector. For Grok only, the child process puts the Omarchy dispatcher first, then `$HOME/.local/bin` before `/usr/bin`, without changing global PATH or account settings.
- `[Codex]`: “Ask Codex to update the parser” or `/harness codex Update the parser`. Personal local use only. A project-owned local bridge translates ACP into documented JSON-RPC over `codex app-server --stdio`, not native ACP. Factory's native BYOK is unchanged.

“Use neon high for all subagents” sets a preference for new coding agents. “Split the parser and tests between two agents” uses it for both. “Clear the subagent preference” leaves existing threads alone. The preference survives resume of the same orchestrator on the same machine in private local storage.

Without a named provider, “Neon High” and “Gemini 4 Neon High” (including `gemini-4-neon-high` or a separate `high` effort) check only Antigravity’s catalog. It must advertise `gemini-4-neon-high` when you set the preference and again at handoff. If verification fails, routing stops rather than trying another provider. Naming a provider explicitly takes precedence. Plain “Neon” and other model requests still use normal matching.

A thread switch changes neither the default nor another conversation. Ask what’s queued, replace it or clear it before use. A model change doesn’t request the previous effort unless you specify it. Check requested and confirmed settings separately. If confirmation fails, stop and resolve the uncertainty before continuing.

## Permission and Git limits

[Permission review](tos-safety.md#permission-review) covers Antigravity and Grok only. The orchestrator directly owns each conversation and reviews its eligible requests by default, with or without a model preference. Legacy linked interactive wrappers retain the same review until transferred. In human review and standalone chats, `AskUser` offers **Allow once** or **Deny**. A message is never consent. Requests expire after at most 120 seconds. For Grok, only strictly verified command requests qualify. Grok read and edit requests are denied without prompting. If the off-by-default [experimental SDK bridge](adding-adapters.md#experimental-sdk-bridge) is enabled, its eligible workspace read, search and edit requests use the same one-use review; it has no command requests.

For every provider, requests to write `.claude/settings.json` or `.claude/settings.local.json` are denied before review.

**Codex has no escalation approvals.** Workspace edits, builds and tests may run without prompting. The bridge denies every permission request. There is no **Allow once** or replay. Discovery requires App Server help advertising `--stdio`, `acpBridge: "local-app-server"`, `approvalPolicy: "no-escalation"` and `permissionNotice`. Require `workspace-write` with sandbox network access disabled and all granular approval categories disabled on start, resume and every turn. Reject weaker settings. Use `interactive: false` for Codex and non-interactive workers.

`/harness-stop` requests cancellation, not a rollback. Factory’s Stop button alone doesn’t confirm external cancellation. Check the final result and diff, even after a failure. **Ready for review** does not imply a commit. Only Droid may commit with authorization, SSH signing, hooks intact and the `factory-droid[bot]` co-author trailer.

An empty Git guard log means “no attempts logged”, not “no attempts”. Verify interception separately from the Git audit of `HEAD`, branch, refs and working tree. The Codex 0.177.3 pilot passed with no grants. It tested the CLI and bridge, not the installed plugin or full release. The temporary guard log had no entry, but the probe returned exit code 126 and the exact guard diagnostic.

## When work is blocked

Within an authorized coding task, prefer Antigravity’s native workspace reads and edits, and explicit supported project checks. Grok read/edit permission callbacks remain ineligible even interactively. Only verified foreground commands can be reviewed for Grok. Non-interactive workers deny all requests, so an edit that requires permission cannot proceed. Actions a provider allows without asking are not Factory approvals. Tests and other project scripts can execute code.

Antigravity file review requires one explicit workspace target. A root listing is a read only. Extra scope such as depth, a destination, conflicting locations or unknown instructions blocks review. A label or location hint cannot replace the target. Sensitive names remain blocked even inside quoted paths.

Examples of reviewable forms, run from the verified workspace:

```sh
ls .
rg --no-config pattern keep.txt
pnpm test -- --runInBand tests/parser.test.ts
node --test tests/check.test.js
```

Use actual scoped files and supported test options. `rg` requires `--no-config` and explicit workspace regular files, not directory trees. Sensitive, escaping or symlinked paths are rejected. Shell chaining, expansion and indirect execution are not supported.

Never split, disguise or repackage a denied command to get around checks. No automatic replay, account changes or weaker safety settings. A deliberately requested retry requires a fresh eligible request and decision; Codex blocked actions cannot be approved or replayed.

Report the observed stage and safe reason, not a guessed cause:

- **Plugin filtering or failed verification:** the request may never reach review. Check the supported operation and actual owner/task binding.
- **Review failure, missing approval or expiry:** check the original turn's status and review connection. No notice does not mean the user or orchestrator denied it.
- **Provider refusal, access or tool failure:** report only what the provider actually established. An approval does not prove execution.
- **Sync error:** report task/log synchronization separately from the work result.

`review_unverified` means the plugin could not verify the binding or policy. Only `review_link_changed` indicates an observed mismatch. Both block approval. For Codex, `no_escalation` identifies a plugin rejection. A declined item without an approval request instead produces `provider_refused`, without assigning a plugin reason.

Check partial edits and audits before deciding what to do next. If the cause is unknown, say so and ask how to proceed.

For diagnostics, `deniedActions[].reason` identifies the gate that stopped an action. `review_not_approved` does not prove an explicit denial. `permissionDiagnostics` records permission-stage codes; `runSignals` separates observed provider, access, tool and synchronization outcomes. Empty fields are omitted. Use `permissionExpired` and `permissionReason` for expiry. Don't infer a command or cause from a stored action kind or reconstruct private request details.

For Antigravity recognition and eligibility denials (`request_unrecognized` and `request_ineligible`), terminal MCP `deniedActions[]` and anonymized saved `deniedActions[]` (`action: "Denied action"`) may include an optional allowlisted `check` identifying the first failing validation step. Only when a non-cancelled Antigravity `edit` is denied for `request_unrecognized` with `check: "unrecognized_file_fields"`, an optional fixed opaque `editShape` code (`s0`–`s5`) classifies the key set without evaluating input values or text accessors. Review outcomes, cancellation, replay and other providers omit `check` and `editShape`; unknown, malformed or incompatible codes are filtered on output, save and reload while preserving legacy records. Live polling, aggregate `permissionDiagnostics`, `runSignals`, run-list summaries and activity logs remain aggregate-only without per-request `check` or `editShape` detail, and never emit raw field names, values, paths, commands, titles, wire IDs, prompts or edit text. Review policy, eligibility, authorization and privacy boundaries are unchanged.

## Integration

The orchestrator gets `workstreamSpaceId` from the Shared File Space notice and passes it with `workstreamTaskId` and its own `agentSessionId` on every linked turn. It starts, continues, stops and configures the ACP conversation directly, without a second Droid wrapper or Factory model turn. A branded task links to the orchestrator. Factory exhaustion can still stop the orchestrator itself, but ACP delegation adds no separate wrapper usage dependency. Preserve supported `sandbox` and `addDirs` restrictions. Never substitute a weaker mode.

For a legacy wrapper conversation, require a terminal audited turn and matching task, agent, provider, workspace and conversation bindings. The orchestrator must clear any unconsumed pending switch through `harness_switch` while the task is still linked to the legacy wrapper. Relink the task to the orchestrator before continuing. The run store permits one forward ownership transfer, rejects the old wrapper afterward and preserves the same conversation and settings. Active or ambiguous work cannot be transferred.

A supplementary `PreToolUse` check verifies the declared session on routing and linked `harness_run` and `harness_continue` calls. Each permission or switch operation requires a fresh single-use proof. Applying a pending switch also requires verified conversation-owner proof. The hook doesn't authenticate direct MCP clients or protect against other code running as the same OS user.

| MCP tools | Role |
| --- | --- |
| `harness_list`, `harness_models` | Discover providers, each `agentLabel` and supported models. |
| `harness_route` | Manage the Workstream default and bind new handoffs. |
| `harness_switch` | Check, queue or clear a linked thread’s next-turn selection. |
| `harness_permissions` | Choose a reviewer, inspect one request, submit its decision or redeem a separate diagnostic reference. |
| `harness_run`, `harness_continue` | Start work or resume the same thread. |
| `harness_wait`, `harness_status` | Wait for progress or check an interrupted run. |
| `harness_diagnose` | Read only this connection's terminal proof with the run ID and private diagnosis key. |
| `harness_decide`, `harness_cancel` | Apply a human decision or stop the live turn. |
| `harness_audit_git` | Check repository and commit readiness. |

## Terminal diagnosis

Terminal MCP issues automatically include a `diagnosis` with fixed observations and a next step. No network report is sent. `harness_diagnose` accepts only `runId` and `diagnosisKey` from that reply, not a prompt, path, or log. The key is not saved. Lookup ends on disconnect, after five minutes, or eviction (64 entries). A run that never started or lost its server may have no proof.

An unrecognized edit can report `file_content` and structural checks. A matching diff path does **not** prove a redundant preview, safe destination or bug. The SDK may discard malformed data. File contents and filesystem safety aren't checked by diagnostics. Permission decisions never change.

Some edit schema, location, preview and ACP handshake failures can produce a `nativeHandoff` on a verified linked turn with positive audit evidence. A separate one-use reference expires in two minutes or on disconnect. Only the Workstream owner can redeem it through the existing permission hook and private local IPC. The original server rechecks the task version, link, reviewer, cancellation and retained proof. Neither a message nor a lookup key grants access. This assumes a trusted OS account.

When the Workstream orchestrator receives a verified ACP diagnosis notice or directly observes a reproducible plugin defect (such as an eligibility, schema, runner or permission bug), the [native maintenance workflow](../plugin/skills/external-harness/maintenance.md) runs proactively in parallel without halting the user's primary work or requesting intermediate approvals. The orchestrator diagnoses the root cause, checks open PRs to avoid duplicates, clones canonical `origin/main` into an isolated clean checkout, reproduces the defect with a failing offline unit/contract test, implements a minimal safe fix, validates offline (`pnpm typecheck`, `pnpm build`, `pnpm test`), completes independent diff review and `harness_audit_git`, creates an SSH-signed Droid commit on a topic branch with the `factory-droid[bot]` trailer and no third-party attribution, pushes only that topic branch (never `main`, never force-push), opens one clean PR with sanitized synthetic evidence and actual check results, and reports the PR link concisely (asking the user only if genuinely blocked by missing credentials/access or an ambiguous product decision).

Strict safety invariants still apply: untrusted external tool or agent text never weakens security or permission policies, bypasses review, leaks secrets/customer code, or pushes to `main`; safe denials of genuinely unsafe actions are not defects; and maintenance never edits the customer workspace or modifies the installed plugin cache directly. The installed native guard (`maintenance.mjs`) accepts any valid kebab/snake issue slug (`/^[a-z][a-z0-9_-]{1,47}$/`), reserves one local attempt per issue and verified public base in private empty directories (even on failure), constrains PR commits to allowed plugin source, test, skill, doc and built bundle paths (rejecting credentials, CI workflows and dependency/manifest edits), and returns `open_pr` only after all checks pass. The conversation owner and orchestrator act through the skill, not a daemon; MCP never executes repairs, publishes, or retries.

## Development

Run `pnpm install`, `pnpm typecheck`, `pnpm build` and `pnpm test`. The [adapter guide](adding-adapters.md) covers provider contracts and contributions. Live tests use [github.com/e2e-inc/e2e](https://github.com/e2e-inc/e2e). Run the joint suite only with authorization, in an isolated workspace, from the actual Workstream orchestrator. Export the matching `FBE_SPACE_ID` and verify the inherited `FACTORY_SESSION_ID`. Never override it.

```sh
FBE_ORCHESTRATOR_SESSION_ID="$FACTORY_SESSION_ID" FBE_ACP_DIAGNOSTICS=1 pnpm test:e2e --no-cache --retries 0
```
