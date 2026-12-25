# External harness adapter contract

**Offer only installed, compatible harnesses.** A launcher on `PATH` alone is not enough. Antigravity and Grok expose native ACP. Codex uses the local bridge.

| Provider ID | Agent label | Historical Linux x86-64 validation baseline | CLI launcher | On-demand model discovery |
| --- | --- | --- | --- | --- |
| `antigravity` | `[Antigravity]` | [1.5.29](https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_amd64.json) | `agy acp` | `agy models` |
| `grok` | `[Grok]` | [2.0.15 unified](https://x.ai/cli/unified/latest) | `grok --no-auto-update agent stdio` | `grok --no-auto-update models` |
| `codex` | `[Codex]` | [0.177.3](https://github.com/openai/codex/releases/tag/rust-v0.177.3) | `codex app-server --stdio` via [bridge](#codex-only-bridge) | App Server `model/list` |

`SUPPORTED_VERSIONS` in `src/adapters/versions.ts` records historical validation baselines, not an allowlist. Discovery accepts older, newer and prerelease clients with recognizable CLI version output and the required protocol launch help. Report the actual version, never substitute a baseline. Discovery is offline and starts no session. At runtime, require ACP v1, supported session operations, verified model/effort and unchanged permission/sandbox safeguards; stop before work if any required control is absent or incompatible. The user manages normal installations. Do not download, install, update or bundle a private CLI.

Disable Antigravity updates with `AGY_CLI_DISABLE_AUTO_UPDATE=true` in the child environment. Use [Grok's documented `--no-auto-update` flag](https://docs.grok.com/build/cli/headless-scripting.md). Match the unified version, **not** the embedded legacy `public` version. On Omarchy, keep the Git guard and account launcher first. For Grok alone, prefer a trusted user-owned `~/.local/bin/grok` ahead of the legacy system binary in the child `PATH`. Never reorder a project shadow or change global `PATH`.

Check installation quietly with Omarchy's local `--installed` check or safe executable discovery elsewhere. Check version and relevant command help only for installed providers. Do not call a model during discovery. `listAdapters()` describes implementation support; `listAllProviders()` offers only the installed, ACP-capable subset.

Use natural language or `/harness`, `/harness-models` and `/harness-stop` with one generic worker. For a missing, unknown, incompatible or unverified harness, return only the available names or “No supported ACP harnesses are available.” If the search runs out of time without finding any, report that it did not finish instead. Never prompt to install, start a login, invoke the missing provider or silently choose another one.

## Experimental SDK bridge

This branch proposes a single additional exception, pending maintainer approval.
The adapter is not registered by default. Set `FBE_EXPERIMENTAL_CLAUDE=1` in the CLI or MCP server environment to enable it.
`claude` (`acpBridge: local-agent-sdk`, label from `harness_list`) uses ACP v1 to an in-process agent
backed by the [official TypeScript SDK](https://code.claude.com/docs/en/agent-sdk/typescript).
The SDK drives the verified user installation. There is no native `claude acp` claim,
direct inference API or custom print-mode fallback. Platform binary packages are excluded.

Name the provider explicitly. Version and help discovery does not call a model and requires `--effort` among the CLI flags.
`harness_models` opens a short-lived SDK query without a prompt and reads `supportedModels()`, including per-model `supportedEfforts`.
Normal turns allow `Read`, `Edit`, `Write`, `Glob` and `Grep`, gate the input stream on hook acknowledgment, effective `setPermissionMode`
and a unique match between the SDK catalog and `getContextUsage().model`.
`canUseTool` forwards eligible requests through ACP `session/request_permission` as single-use (`allow-once`/`reject-once`, never `updatedPermissions`), and deduplicates reviewed denials against `permission_denials`. Local denials end the turn normally; only a `refusal` stop reason from the SDK is reported as a provider refusal.
A withdrawn request cancels its review without affecting later ones. Writes to `.claude/settings.json` and `.claude/settings.local.json` are blocked in `PreToolUse` and again before review.
The worker gets only the vetted environment: allowed overrides and removals apply, API-key variables are never forwarded.
Effort (`low`, `medium`, `high`, `xhigh`, `max`) requires an explicit model and must appear in that model's advertised `supportedEfforts` before input.
The bridge passes `--effort` via the SDK and, before any prompt, requires `get_settings` to report the same `applied.effort`. A different or missing value stops the turn with no prompt sent.

**Also pending maintainer approval, as part of this exception:** reading effective effort uses the SDK's `getSettings()` method, which sends the `get_settings` control request.
The method exists at runtime but is missing from the public `Query` type, so it is not a documented public API. The reply also contains the CLI's merged settings. The bridge reads only `applied.effort` and does not log or forward the rest.
The public types report effective effort only after a prompt, in hook events and sometimes `system/init`, too late to stop an unconfirmed turn. A missing method or changed reply also stops the turn before any prompt.
Recheck this on every SDK upgrade and switch to a public equivalent if one appears. If this request is not approved, reject effort selection rather than sending an unconfirmed prompt.

Hooks then detect drift: `PreToolUse` blocks the tool and stops the turn on a mismatched `event.effort.level`,
and `Stop` must match before any `result` is accepted, including after a denial. A terminal SDK error always fails the turn, even after a denial or without `Stop`. `system/init` is checked when it reports effort.
Metadata frames (`command_lifecycle`, `rate_limit_event`) are ignored before `system/init` only after checking `session_id`;
child (`parent_tool_use_id`), replay (`isReplay`) and `<synthetic>` frames are filtered out, and streamed text blocks are reconciled with snapshots.
The session ID is supplied on start or resume and checked on returned events, not independently
confirmed by the CLI before input. A mismatched event stops the turn, not a rollback.

The SDK is a dependency of `src/claude` only. `pnpm build` bundles it into `plugin/bin/claude-bridge.mjs` and `dist/claude/index.js`,
then `scripts/check-dist.mjs` imports the built `dist/` entry points.

Run `pnpm test:e2e --no-cache --retries 0 tests/claude-sdk.e2e.ts` after building.
This uses the actual SDK and packaged CLI/MCP server with a simulated vendor executable.
It does not validate a subscription, a real edit by Claude Code or hosted use.

## Codex-only bridge

The `[Codex]` integration is for personal local use. It does not change Factory's native BYOK. Every turn, including a follow-up, goes over ACP to this project's local bridge. The bridge translates to the installed, unmodified `codex app-server --stdio` using [OpenAI's documented JSON-RPC protocol](https://developers.openai.com/codex/app-server/). Codex runs its own agent loop. The launch descriptor names the bridge's CLI target, **not a native ACP command**.

Discovery reads the actual `codex-cli` version from `codex --version` and requires an explicit `--stdio` flag in `codex app-server --help`. These checks do not start App Server. Only Codex reports `acpBridge: 'local-app-server'`. Use `model/list` on demand for model discovery and to validate a selected model on start and resume. Require one visible catalog ID and check any requested effort against that entry's `supportedEfforts`. A catalog entry does not prove account access.

Pass the selection as initial ACP options. The bridge maps the ID to the App Server model and verifies `model` and any requested `reasoningEffort` in the `thread/start` or `thread/resume` response. Reapply the selection on every `turn/start`. That response does not independently confirm the settings. Stop on a reported mismatch or reroute.

**No Codex escalation approvals.** On thread start, resume and every turn, require `workspace-write`, sandbox networking off and [granular approvals](https://developers.openai.com/codex/config-reference/) with all categories disabled. This includes sandbox escalation, permission grants and rule-based approval prompts. Verify effective settings; reject weaker or unverified controls. Never fall back to `untrusted`, bypass the sandbox or alter the user's settings. A single approval under the retired `untrusted` policy could also authorize a [retry outside the sandbox](https://github.com/openai/codex/blob/rust-v0.177.3/codex-rs/core/src/tools/orchestrator.rs#L400-L493).

Before delegation, disclose that ordinary sandbox-allowed edits and commands, including test and build scripts, may run without prompting. Reject every remaining Codex permission request. Never offer “Allow once” or replay a blocked action. Report observed denials and failures.

Do not use `codex exec`, a second CLI or an external adapter. For each release, verify the effective policy, streaming, a guarded edit, same-thread continuation, cancellation, cleanup and Git protections in a disposable live pilot. Test refusals and policy mismatches offline. The 0.177.3 pilot verified worker interception by the Git guard's diagnostic and exit 126, but the temporary guard log was unavailable. Report that limitation, check Git state independently and never loosen restrictions for logging.

## Contributing an adapter

Only the interactive Factory `external-harness` skill may make a contribution offer, never automatic discovery, the registry or the runner. The user must explicitly request a particular **unregistered** harness. Verify only that harness: its official CLI must already be installed and its vendor must document native ACP. The Codex exception does not extend to contributions. Do not turn prompt text into a command, execute an unknown binary, inspect account state or call a model to verify eligibility. If either check is uncertain, use the ordinary unavailable response.

Ask once: “That CLI is installed and supports ACP, but the plugin doesn’t support it yet. Build and validate an adapter for an upstream contribution?” Offer **Build and validate** or **Not now**. A refusal ends the request. Neither choice delegates the original task, retries it or switches providers.

1. **Check prerequisites.** On acceptance, verify the [upstream project](https://github.com/Cynnamoroll/factory-external-acp) contains the plugin source and review the provider's terms. Work in an isolated source checkout, not the user's project or a plugin cache. If the source is absent, stop and report that blocker. Do not add the whole plugin to an adapter change.
2. **Build and validate.** Follow the repository instructions. Limit changes to the labeled adapter, its integration with the existing ACP runtime, docs and tests. Check discovery, compatibility, streaming, edits, one-time approval and denial, continuation, cancellation, cleanup and Git safeguards. Run the repository's offline checks and `pnpm test:e2e`, using the real CLI only with authorization on disposable data. Review the diff and use only authorized, signed Droid commits. Stop and report any failed prerequisite or check.
3. **Ask separately before publication.** Show the diff summary, validation results, branch, proposed pull request title and body, and [upstream target](https://github.com/Cynnamoroll/factory-external-acp). Obtain explicit approval for the specific fork, push and pull request actions needed. The build choice grants none of those permissions. Preserve the upstream default branch and existing files.

## Agent turns must use ACP

Use Agent Client Protocol (ACP) for **every** turn, including retries and follow-ups. All providers except [Codex](#codex-only-bridge) must expose ACP through the unmodified official CLI itself. See [the Antigravity ACP guide](https://antigravity.google/docs/ide/extensions/acp/) and [the compliance rules](tos-safety.md). Discovery and version checks may use other documented CLI commands, but may not send prompts. No print-mode fallback, direct model API, credential bridge, or third-party wrapper.

`HarnessAdapter` in `src/adapters/types.ts` describes the provider, not an alternative agent loop. For example:

```ts
readonly id = 'antigravity';
readonly displayName = 'Antigravity';
readonly agentLabel = '[Antigravity]';
readonly binary = 'agy';
readonly protocol = 'acp';
readonly launch = { command: 'agy', args: ['acp'] } as const;
```

- Implement `checkAvailability()` and `listModels()` using supported discovery interfaces. For an explicit model request, pass the fresh, original `checkAvailability()` result to `listModels(info)` once, or let `listModels()` run its own preflight. Use the exact verified absolute launcher and the same scoped `PATH`, not a new lookup from the child directory. Discovery does not grant permission to run a turn or establish subscription rights.
- `HarnessRegistry.register()` checks the provider, label, protocol and exact approved launch. Declaring `protocol: 'acp'` alone is insufficient. Keep the executable and arguments separate. Do not embed a prompt, shell expression, permission bypass or user-supplied flags in the launch.
- Call `executeHarnessRun()` for guarded delegation. The runner dispatches through `HarnessRegistry.run()`, which rechecks eligibility and calls the shared `runAcpTurn()` transport. There is no adapter-supplied `run()` path. Keep the Git guard active through child cleanup and audit every outcome.
- Use the exact bracketed `agentLabel` from `harness_list` for every external agent, for example `[Antigravity] Fix the parser`. `formatHarnessAgentTitle()` adds it once. Label new tasks the same way; do not rename existing tasks. Keep these labels out of commits.

## Model and effort selection

Resolve new coding handoffs on demand with `harness_route`. Match an exact model or unambiguous shorthand against current catalogs from installed providers. Ask for clarification if more than one choice matches. A one-task override replaces the whole selection for that task only. It never changes an existing conversation.

Only the verified Workstream orchestrator can queue a next-turn switch with `harness_switch`. Bind it to the same conversation owner, task, provider, workspace and conversation. For a legacy linked wrapper, complete verified ownership transfer first. Check the current revision before replacing or clearing a pending choice. Never change a turn already underway, even during a permission wait. Do not accept a direct model override on `harness_continue`.

On the next explicit follow-up, verify the owner, binding and advertised settings again. Apply the selection on the same session and record confirmation **before** sending the prompt. Reapply and verify it on later resumes as needed. A failed attempt is not confirmation. After partial configuration or drift, require explicit recovery and revalidation, never fallback or replay.

For native ACP, inspect [session configuration options](https://agentclientprotocol.com/protocol/v1/session-config-options) on both `session/new` and resume:

1. Find the unique `model` selector and exact advertised value. If a change is needed, send `session/set_config_option` with the selector's `id`. Use the returned `configOptions` in place of the old list.
2. Check the requested effort against `thought_level` **after** selecting the model. A model-only request needs no effort control. Never drop a requested effort.
3. Verify the final `currentValue` for every requested setting before `session/prompt`. Stop if a choice is missing, ambiguous, rejected or ignored, or if a live update reports a mismatch. Report `requestedModel` and `requestedEffort` separately from the confirmed `model` and `effort`.

The Antigravity catalog's `gemini-4-neon-high` corresponds to `model=gemini-4-neon` and `thought_level=high`. `xhigh` is a different effort. Switching to `gemini-pro-orchestrator-neon` removed the effort selector in the 1.5.29 pilot. Unified Grok 2.0.15 confirmed switches between `grok-4.6` and `grok-4.7` without a `thought_level` selector. Reject effort requests for those sessions. Use the [bridge contract](#codex-only-bridge) for Codex.

## Sessions, capabilities and decisions

- Expose the opaque ACP session ID as `conversationId`. Bind continuation to the same provider and workspace. Report unsupported or failed continuation, including incompatible legacy conversations, rather than silently starting a replacement session.
- Leave the Antigravity mode unset unless explicitly requested. Apply `default`, `plan` or `accept-edits` only if advertised and verified. Unified Grok 2.0.15 advertised modes, but their semantics have not been validated. Do not expose a Grok mode selector or apply Antigravity flags or defaults to Grok.
- Before delegating, explain that vendor rules can allow actions without prompting. Decline read-only, no-shell or always-ask requirements that cannot be enforced. Neither a requested mode nor an old CLI flag grants blanket permission.
- Send `init` with the session ID when known. Normalize live updates as `HarnessEvent` values; keep replay, private data and raw protocol messages out of live progress. Distinguish partial work, denial, cancellation, timeout and errors from success. Close the child on every exit.
- For an eligible Antigravity or Grok decision, call `onPermission(request, signal)`. The request identifies the conversation, tool call, workspace, title, kind, paths and optional command. Only `allow_once` can approve that specific action. Deny missing, cancelled, stale, unsafe, unknown or unanswered requests. Never ask the user to authorize a forbidden Git action. Codex never offers approvals. A provider may handle some actions internally without an ACP permission request.
- **Grok approval is limited to a single verified foreground Bash command.** Require the requesting session to match the active ACP session exactly, the raw and canonical inputs to agree, the highlighted words to cover the entire command and both one-shot option IDs and kinds to match. Reject unknown modifiers, background execution, file reads, edits and all other permission kinds. Keep the opaque wire ID for replay checks and give the conversation owner only a temporary random binding. A rejected action must not fall back to the generic approval flow.

### Workstream review channel

Keep provider eligibility in the shared ACP path. The Workstream orchestrator directly owns each conversation and reviews every eligible request by default, including resumed turns without model overrides. Legacy linked interactive wrappers retain the same review until a verified transfer. Do not delegate to another reviewer on failure. Use `AskUser` and `harness_decide` only for human review or standalone interactive chats. Non-interactive workers deny requests.

1. The orchestrator retains the live turn and its `agentSessionId` is the conversation owner ID. In orchestrator mode `permission_required` carries top-level `approvalMode: "orchestrator"`, `reviewId` and `expiresAt` instead of `permission`. The orchestrator inspects and decides directly. Only a legacy wrapper sends the task and review references to the orchestrator, then uses bounded `harness_wait`. A reference cannot authorize a request.
2. Only the verified orchestrator uses `harness_permissions`. Every operation requires `action`, `workstreamSpaceId`, `orchestratorSessionId` and fresh one-use proof from the installed hook for those exact inputs, including any additional fields. `show` takes no extra fields. `set` takes `mode` (`human` or `orchestrator`), independent of the model preference.
3. Verify actual membership, ownership and task linkage. Both `inspect` and `decide` need `workstreamTaskId`, the owner's `agentSessionId` and `reviewId`. Inspect on the same MCP connection before allowing. Return only the bounded action and context, never a provider title, prompt or opaque vendor IDs. Submit `decision: "allow_once"` or `"deny"` once. Submission is not proof of execution.
4. The original owner process must recheck the live request, conversation, workspace, provider, binding and eligibility before applying a decision. Reject expired (at most 120 seconds), repeated, changed, cancelled or disconnected requests. No replay. Verify installed cross-session behavior separately from scripted tests.

## Verification

Run focused offline contract tests with `node --import tsx --test tests/provider-contract.test.ts`. Verify invalid labels, non-ACP protocols, unapproved launch arguments and provider changes fail before execution. Check the CLI's readiness with local fixtures. Verify that model discovery happens only on demand.

For separately authorized live checks, use the project's `e2e` framework and disposable data. `pnpm test:e2e --no-cache --retries 0 tests/routing-pilot.e2e.ts` checks native model switches, High availability and empty-session resume without sending prompts. Verify real turns and follow-ups separately through the bundled plugin.

`pnpm test:e2e tests/grok-pilot.e2e.ts --no-cache` verifies the real Grok launch, a rejected command, a resumed session with one allowed edit, cancellation, cleanup and Git shim inheritance. A rejected Grok command can end the turn with `cancelled`; use the explicit decision to distinguish denial from a user stop. Distinguish pilot results from bundled plugin and Factory interactions.
