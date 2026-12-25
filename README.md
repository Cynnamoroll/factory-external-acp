# Factory External ACP

**Experimental branch:** Explicit `claude` requests use a [local Claude Agent SDK bridge](docs/adding-adapters.md#experimental-sdk-bridge).
This is a proposed exception to upstream's native ACP and provider SDK rules, not an approved release.
It is off by default. Export `FBE_EXPERIMENTAL_CLAUDE=1` in the environment that starts the CLI or MCP server to opt in.
Workspace reads and edits can happen without prompting. Other eligible file requests get a one-use [permission review](#permission-review); everything else is denied, including writes to Claude settings files.
Use a trusted disposable workspace. Effort levels require an explicit model. The applied level is confirmed before work and checked again by runtime hooks.

Delegate coding tasks from Factory Droid to Antigravity, Grok Build or Codex through their official CLIs. The Workstream orchestrator owns each conversation directly; follow progress in its chat and **Tasks**.

## Install

On Linux x86-64, you need Factory Droid, Node.js 22+, Git and at least one authorized CLI:
Antigravity, unified Grok Build or Codex. Compatible older and newer clients can appear;
there is no exact-version pin. Discovery checks the CLI's protocol launch capabilities
and reports its actual version. Required session and safety controls are checked before work.

Name the release folder `factory-external-acp`. From its root, run:

```sh
droid plugin marketplace add "$PWD"
droid plugin install factory-external-acp@factory-external-acp --scope user
```

Start a fresh Droid session. Use `/harness` to see available harnesses and `/harness-models grok` to list Grok models.

> **Factory UI limitation:** Factory’s model picker can’t change the external model. The orchestrator’s displayed model can differ from the one doing the work. A task label like `[Grok]` identifies the harness, not the model.

ACP delegation adds no second Factory model-usage dependency. Factory exhaustion can still stop the orchestrator’s own turns.

## Try it in a Workstream

If these models are available, tell the orchestrator:

1. “Use neon high for all subagents.”
2. “Use Grok 4.7 for this task only. Fix the parser’s empty-input bug if permitted. Stop if blocked.”
3. “Switch the parser agent to Grok 4.6 on its next turn.”
4. “Have that same agent test whitespace-only input too.”

Antigravity’s Neon High stays the default for new coding agents in this Workstream.
A switch queues a model from the same harness. It doesn’t interrupt work or start a turn.
The next follow-up uses the same conversation and checks the model before sending work.

Use `/harness-stop` to request a stop. Check for partial edits. Stopping isn’t a rollback.

## Permission review

Use a trusted workspace. Provider rules can allow edits or commands without asking Factory.
The orchestrator reviews eligible permission requests by default. To decide yourself, say before delegating:
**“Ask me about ACP requests in this Workstream.”**

**Grok edits can be blocked.** Factory denies Grok requests for native reads or edits, even in interactive sessions. Only verified foreground commands can be reviewed. Non-interactive workers cannot approve any request. If Grok requires permission to edit, the worker cannot make that edit. An action Grok allows without asking is different from a Factory approval.

**Codex is for personal local use only.** It can run workspace commands without prompting. There’s no escalation: blocked actions can’t be approved.

[Updates and reference](docs/reference.md) · [Safety and permissions](docs/tos-safety.md) · [Supported adapters](docs/adding-adapters.md)
