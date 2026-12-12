# Factory BYOK Extended

Ask Droid which harnesses are available, then name one for a coding task. Follow the work, answer requests and review changes in Factory. The plugin delegates through official CLIs using Agent Client Protocol (ACP). It doesn't provide a raw model API.

> **Factory UI limitation:** Orchestrators can delegate work to external harnesses, but Factory’s model picker can’t change the model those agents use. Factory displays the Droid wrapper’s model, which can differ from the model doing the work. This is a limitation of Factory’s UI, not the plugin. Use the bracketed agent label to identify the harness.

**Before you delegate:** The selected provider's own rules can allow edits or commands, or deny them, without asking Factory. Don't assume a sandbox, read-only access or a prompt for every action. Use a trusted workspace with content you can share with the provider. If you need a guarantee such as no writes or no shell access, keep the task with Droid instead.

**Codex has no escalation approvals.** Workspace edits and commands, including builds and tests, may run without prompting. The bridge denies every permission request. There is no **Allow once** or replay for a blocked action.

## Try it in a Workstream

> **You:** Have Antigravity fix the parser’s empty-input bug and test it.
>
> **[Antigravity] Fix empty-input parsing** · Working\
> Reproduced the failure. Updating the parser and its regression test.
>
> **Waiting on you** · Run `pnpm test` in `/work/parser`?\
> This executes project scripts. **Allow once** / **Deny**
>
> **Ready for review** · 2 files changed · 12 tests passed\
> Empty input now returns an empty list. No commit made. Review the parser and regression test in the linked task.
>
> **You, in the same agent:** Cover whitespace-only input too.

Illustrative exchange, not a test result. No command or session ID is required.

- **Find the work.** Open the labeled agent in **Agents**, or the linked task in **Tasks**. The wrapper is a real Droid session. Its task links to a progress log (`tasks/<id>/harness-run.md`). Routine progress stays there; decisions, blockers and results come back to you.
- **Decide.** For Antigravity and Grok only, the interactive wrapper shows the exact action, location and impact of an eligible permission request. For Grok, only strictly verified command requests qualify. Grok read and edit requests are denied without prompting. Allow an eligible action once or deny it. An unanswered request expires after at most two minutes. Approval isn't proof that the action succeeded. Review what ran before requesting a scoped retry.
- **Stop.** Tell the owning agent “Stop this task” or use `/harness-stop`. This requests cancellation of the current turn, not a rollback. Wait for a confirmed outcome and inspect any partial edits. Factory's Stop button interrupts Droid; don't assume it also stopped the external process. After a lost connection, ask for status before resuming.
- **Follow up.** Message the same agent. The wrapper keeps the workspace, task, conversation and safety settings together, including any requested `sandbox` and authorized `addDirs`. If Droid can't verify the original settings or resume over ACP, it stops and explains why. Starting over requires your consent. Existing logs are retained.

Outside Workstreams, the interactive Droid chat can own the same workflow without creating an Agents entry or task. `harness-worker` is a separate, non-interactive custom droid. It can't ask for permission or grant it. It can return a safe description of an eligible denied action to its parent when available. That isn't an approval or a way to override a Codex denial.

## Commands

Use `/harness` first. The plugin checks Omarchy or PATH quietly on startup and refreshes on demand and before delegation. It offers only supported, installed, ACP-ready harnesses. Discovery doesn't run a model, confirm account access or change your machine.

**CLI versions:** The plugin targets the exact latest stable upstream Linux x86-64 CLI versions at plugin release: Antigravity 1.5.29, unified Grok Build 2.0.15 and Codex 0.177.3. Discovery checks the local installation, not account access.

Discovery is offline and uses normal user-managed installations only. Older, newer, prerelease or incompatible CLIs are hidden and cannot start or continue a turn. No automatic updates, private CLI copies, downloads or fallback. A newer upstream version requires validation and a new plugin release.

If a supported CLI is unavailable, missing or unverified, you'll see only the available names or “No supported ACP harnesses are available.” Droid stops without prompting or switching providers. Antigravity is the default only when available. Droid never defaults to Grok or Codex, even if only one is available.

| Ask in plain language | Equivalent shortcut |
| --- | --- |
| Which harnesses are available? | `/harness` |
| Which models does Antigravity list? | `/harness-models antigravity` |
| Have Antigravity fix the parser. | `/harness antigravity Fix the parser` |
| Ask Grok Build to add parser tests. | `/harness grok Add parser tests` |
| Ask Codex to fix the parser. | `/harness codex Fix the parser` |
| Stop the parser task. | `/harness-stop parser` |

The examples apply only to providers listed by `/harness`. All use the same workflow for edits, follow-ups, stop and review. A denied action isn't a stop request, even if a provider ends its turn on denial.

- **Antigravity** (`antigravity`, `[Antigravity]`, `agy acp`) and **Grok Build CLI** (`grok`, `[Grok]`) require native ACP. The Grok target is the unified CLI, not the legacy release.
- **Codex** (`codex`, `[Codex]`) is supported for personal local use only, not commercial or hosted use. Every turn goes over ACP to a project-owned local bridge. The bridge uses the official CLI's experimental App Server via documented JSON-RPC (`codex app-server --stdio`), not native ACP. This leaves Factory's native BYOK unchanged.

**Codex compatibility:** Discovery also requires App Server help to advertise `--stdio`. The Codex entry in `harness_list` and `doctor` JSON identifies `acpBridge: "local-app-server"`, `approvalPolicy: "no-escalation"` and a `permissionNotice`.

On start, resume and every turn, the bridge requires `workspace-write` with sandbox network access disabled and all granular approval categories disabled. This rules out sandbox escalation, additional permission grants and rule-based approval prompts. The bridge verifies the settings at start and resume, sends them on each turn and stops if the CLI reports weaker settings. These controls rely on the CLI, not an independent sandbox provided by Factory.

**Upgrading from 0.1:** Omit `mode` for ordinary edits. Grok has no mode selector. Don't request `mode`, `sandbox` or `addDirs` for Codex. Model, effort and Antigravity mode choices depend on the session. Don't use `read-only`, `ask`, `auto`, `edit-and-run`, `allowShell`, permission bypasses or output schemas. They aren't supported. Request `sandbox` or additional authorized directories (`addDirs`) only where supported by the CLI. Never substitute a prompt or a weaker mode for a requested safety restriction.

### Requesting support for another harness

If you explicitly ask Droid to use or add one named, unregistered harness, it can offer **Build and validate** or **Not now**. This happens only when the official CLI is verifiably installed and its vendor documents native ACP support. Droid doesn't run the candidate to check, offer installation or send it your original task. Unknown or unverified requests get the same available-only response. Declining ends the flow.

Accepting starts the [contribution workflow](plugin/skills/external-harness/contributions.md), not publication. Droid checks vendor terms and [upstream source](https://github.com/Cynnamoroll/factory-external-acp) first. If the repository contains only a license or lacks the plugin source, work stops. Otherwise Droid uses a separate checkout, not your project or plugin cache. Real CLI validation requires separate permission. Only after passing validation and review can Droid present the diff summary, results, branch and proposed PR for separate approval of the exact fork, push and PR actions.

## Local Factory plugin

Use Node.js 22+, Git, Factory Droid and the selected provider's already authorized official CLI on the agent machine. The plugin doesn't retrieve credentials. Install the validated plugin release at user scope only. From the root of a checkout named `factory-byok-extended`:

```sh
droid plugin marketplace add "$PWD"
droid plugin install factory-byok-extended@factory-byok-extended --scope user
```

For an existing installation, refresh the cached revision instead:

```sh
droid plugin marketplace update factory-byok-extended
droid plugin update factory-byok-extended@factory-byok-extended --scope user
```

Check `droid plugin list --scope user` for the enabled revision and `droid mcp list` for the connected server. Start a fresh Droid session to pick up updated workflows. The release includes bundled entry points; building from source requires pnpm.

## How the integration works

The [`external-harness` skill](plugin/skills/external-harness/SKILL.md) routes natural requests and slash shortcuts. In Workstreams the orchestrator uses `SpawnAgent` and `UpdateTask` to link one real wrapper to one task per conversation. New agent and task titles start with the provider's exact bracketed `agentLabel`. Existing task titles and links are preserved. Before forwarding a request, Droid checks the task's session link in the space identified by the Workstream's Shared File Space notice. It doesn't guess between attached spaces or similarly named agents.

**Grok on Omarchy:** For Grok only, the required search order puts the Omarchy dispatcher first, then `$HOME/.local/bin` before `/usr/bin`. This lets the dispatcher find the normal user installation instead of an older system binary. The ordering is local to the child process, with no changes to the global PATH, system installation or account settings. In a `[unified]` banner, the leading Grok version identifies the CLI, not the `public` version in parentheses. Version and help checks don't verify account access or a live ACP turn.

| MCP tools | Role |
| --- | --- |
| `harness_list`, `harness_models` | Check availability, ACP support and labels, then discover models. |
| `harness_run`, `harness_continue` | Start a turn or continue the same conversation. On every linked turn the wrapper passes `workstreamSpaceId`, `workstreamTaskId` and its own `agentSessionId`. |
| `harness_wait`, `harness_status` | Wait for progress, a decision or completion; inspect a run after interruption. |
| `harness_decide`, `harness_cancel` | Answer one pending Antigravity or Grok request, or stop any active turn on its owning MCP connection. |
| `harness_audit_git` | Check the repository, recent attribution and candidate commit before signing. |

Only an Antigravity or Grok wrapper that can use Factory's `AskUser` should set `interactive: true`. Keep `interactive: false` for Codex and non-interactive workers. This denies permission requests, **not** actions already permitted by the vendor. A disconnected session cannot approve an old request. Local run records and shared task logs use summaries rather than raw prompts, tool arguments and responses. That doesn't change vendor data handling or Factory chat visibility. Never include credentials.

### Review and Git

External agents leave edits in the working tree. A temporary `PATH` Git guard blocks normal commit, push and history-changing invocations. It is **not a sandbox**: direct executable paths can bypass it, and a `HEAD` check cannot detect every side effect. Droid checks the audit and compares the diff to the prior workspace even after failure or cancellation. Unexpected history changes require investigation, not an automatic reset.

The Codex 0.177.3 pilot passed with no grants. It verified a guarded edit, a same-thread follow-up in a fresh process and an explicit stop. This tested the CLI and bridge, not the installed plugin or full release.

An empty log means “no attempts logged”, not “no attempts”. Codex's sandbox can block log writes. The temporary guard log had no entry in that pilot, but the probe returned exit code 126 and the exact guard diagnostic, confirming interception separately from the before/after Git audit of `HEAD`, branch, refs and working tree. Droid reports logging limits without weakening the sandbox.

Only Droid may create an authorized commit after review and checks, with the configured SSH signing identity, hooks enabled, the `factory-droid[bot]` co-author trailer and zero third-party attribution. The `PreToolUse` hook checks commit commands for attribution and signing or hook bypasses. No commit is implied by delegation.

## Development

```sh
pnpm install
pnpm typecheck
pnpm build
pnpm test
```

The build generates self-contained plugin bundles. Unit and contract tests run offline. All end-to-end tests use [github.com/e2e-inc/e2e](https://github.com/e2e-inc/e2e) via `e2e.config.ts` and `tests/**/*.e2e.ts`. Run `pnpm test:e2e` only when authorized to use live services and an isolated test workspace.

See [standing rules](AGENTS.md), [compliance boundaries](docs/tos-safety.md) and [adapter requirements](docs/adding-adapters.md).
