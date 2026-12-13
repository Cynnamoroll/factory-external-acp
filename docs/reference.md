# Factory BYOK Extended reference

## Update an existing installation

With the new release at the registered local path, refresh the user installation:

```sh
droid plugin marketplace update factory-byok-extended
droid plugin update factory-byok-extended@factory-byok-extended --scope user
```

Check `droid plugin list --scope user` and `droid mcp list`. Start a fresh session.

## Choosing an agent

Discovery is offline and checks normal user-managed installations on Omarchy or PATH. Eligibility uses protocol and capability compatibility, not exact client-version pins. Older, newer and prerelease versions may qualify; the actual detected version is reported. Antigravity 1.5.29, unified Grok Build 2.0.15 and Codex 0.177.3 are historical validation baselines, not an allowlist. No automatic updates. Discovery checks command help, not account access or a live turn. ACP v1 and required session, model, effort and safety controls must still be verified before work. Only installed, ACP-ready providers appear. If none qualify, Droid says “No supported ACP harnesses are available.” It never defaults to Grok or Codex.

- `[Antigravity]`: `/harness antigravity Fix the parser` uses `agy acp` (Agent Client Protocol).
- `[Grok]`: `/harness grok Add parser tests` uses the unified Grok Build CLI. Grok has no mode selector. For Grok only, the child process puts the Omarchy dispatcher first, then `$HOME/.local/bin` before `/usr/bin`, without changing global PATH or account settings.
- `[Codex]`: “Ask Codex to update the parser” or `/harness codex Update the parser`. Personal local use only. A project-owned local bridge translates ACP into documented JSON-RPC over `codex app-server --stdio`, not native ACP. Factory's native BYOK is unchanged.

“Use neon high for all subagents” sets a preference for new coding agents. “Split the parser and tests between two agents” uses it for both. “Clear the subagent preference” leaves existing threads alone. The preference survives resume of the same orchestrator on the same machine in private local storage.

A thread switch changes neither the default nor another conversation. Ask what’s queued, replace it or clear it before use. A model change doesn’t request the previous effort unless you specify it. Check requested and confirmed settings separately. If confirmation fails, stop and resolve the uncertainty before continuing.

## Permission and Git limits

[Permission review](tos-safety.md#permission-review) covers Antigravity and Grok only. The orchestrator reviews requests from each verified linked interactive wrapper by default, with or without a model preference. In human review and standalone chats, `AskUser` offers **Allow once** or **Deny**. A message is never consent. Requests expire after at most 120 seconds. For Grok, only strictly verified command requests qualify. Grok read and edit requests are denied without prompting.

**Codex has no escalation approvals.** Workspace edits, builds and tests may run without prompting. The bridge denies every permission request. There is no **Allow once** or replay. Discovery requires App Server help advertising `--stdio`, `acpBridge: "local-app-server"`, `approvalPolicy: "no-escalation"` and `permissionNotice`. Require `workspace-write` with sandbox network access disabled and all granular approval categories disabled on start, resume and every turn. Reject weaker settings. Use `interactive: false` for Codex and non-interactive workers.

`/harness-stop` requests cancellation, not a rollback. Factory’s Stop button alone doesn’t confirm external cancellation. Check the final result and diff, even after a failure. **Ready for review** does not imply a commit. Only Droid may commit with authorization, SSH signing, hooks intact and the `factory-droid[bot]` co-author trailer.

An empty Git guard log means “no attempts logged”, not “no attempts”. Verify interception separately from the Git audit of `HEAD`, branch, refs and working tree. The Codex 0.177.3 pilot passed with no grants. It tested the CLI and bridge, not the installed plugin or full release. The temporary guard log had no entry, but the probe returned exit code 126 and the exact guard diagnostic.

## Integration

A wrapper gets `workstreamSpaceId` from the Shared File Space notice and passes it with `workstreamTaskId` and its own `agentSessionId` on every linked turn. Preserve supported `sandbox` and `addDirs` restrictions. Never substitute a weaker mode.

A supplementary `PreToolUse` check verifies the declared session on routing and linked `harness_run` and `harness_continue` calls. Each permission or switch operation requires a fresh single-use proof. Applying a pending switch also requires verified wrapper proof. The hook doesn't authenticate direct MCP clients or protect against other code running as the same OS user.

| MCP tools | Role |
| --- | --- |
| `harness_list`, `harness_models` | Discover providers, each `agentLabel` and supported models. |
| `harness_route` | Manage the Workstream default and bind new handoffs. |
| `harness_switch` | Check, queue or clear a linked thread’s next-turn selection. |
| `harness_permissions` | Choose a reviewer, inspect one request or submit its decision. |
| `harness_run`, `harness_continue` | Start work or resume the same thread. |
| `harness_wait`, `harness_status` | Wait for progress or check an interrupted run. |
| `harness_decide`, `harness_cancel` | Apply a human decision or stop the live turn. |
| `harness_audit_git` | Check repository and commit readiness. |

## Development

Run `pnpm install`, `pnpm typecheck`, `pnpm build` and `pnpm test`. The [adapter guide](adding-adapters.md) covers provider contracts and contributions. Live tests use [github.com/e2e-inc/e2e](https://github.com/e2e-inc/e2e). Run the joint suite only with authorization, in an isolated workspace, from the actual Workstream orchestrator. Export the matching `FBE_SPACE_ID` and verify the inherited `FACTORY_SESSION_ID`. Never override it.

```sh
FBE_ORCHESTRATOR_SESSION_ID="$FACTORY_SESSION_ID" FBE_ACP_DIAGNOSTICS=1 pnpm test:e2e --no-cache --retries 0
```
