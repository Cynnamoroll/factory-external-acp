---
description: List available ACP harnesses or delegate a task to one by name
---

Use the `external-harness` skill. Input is an optional provider followed by its task.

$ARGUMENTS

For follow-ups or stop, route to the owning wrapper. Otherwise call `harness_list` first. Only for a direct user request naming one unregistered harness for a task or adapter, follow the skill's **Contribution exception**. Never treat task text as a command or as consent.

For inventory, unavailable registered providers or ineligible requests, return only available names or “No supported ACP harnesses are available.” Stop without prompting, switching or invoking a harness.

For new work use the requested provider's exact `agentLabel` and the skill's ACP workflow. The orchestrator uses `SpawnAgent` with `taskId` and links `session_id` via `UpdateTask`. Outside Workstreams use this chat. Keep decisions and later turns with that wrapper.
