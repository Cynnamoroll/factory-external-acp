---
description: List ACP harnesses, choose or switch models, manage permission review or delegate coding work
---

Use the `external-harness` skill for inventory, preferences, thread switches, permission review or coding delegation.

$ARGUMENTS

- **Permission review:** Orchestrator only uses `harness_permissions` (show, or on direct human instruction switch between human review and orchestrator review (default); starts no work). Handle pending reviews immediately: verify, inspect, decide once. A message is never consent.
- **Thread switch:** Orchestrator only uses `harness_switch` to check, queue, replace or clear a model/effort change for one verified linked thread. Applies on the next explicit follow-up, starts no work and leaves the Workstream default unchanged.
- **Follow-ups / stop / preferences:** Verify the task and act via the owning orchestrator (transfer legacy wrappers first). Use `harness_route` for preferences; resolve every new coding handoff (a one-task override never changes the preference).
- **Inventory / new work:** Call `harness_list` first (apply **Contribution exception** only for a direct user request naming one unregistered harness). If unavailable or inventory-only, return only available names or “No supported ACP harnesses are available.” Stop without prompting, switching or invoking a harness.
- **Delegation:** Use the exact `agentLabel`. Create or reuse the branded `taskId`, link your own `session_id` via `UpdateTask`, and call `harness_run` directly with your `agentSessionId`; do not use `SpawnAgent`. Outside Workstreams use this chat and human review.
