---
description: Stop the delegated turn in this chat or a named Workstream task
---

Use the `external-harness` skill to **stop**, never to start or continue. The optional target is a task or outcome:

$ARGUMENTS

For a direct conversation, the owning orchestrator uses the current chat's active turn. For a legacy wrapper conversation, route to its original linked wrapper; only terminal, audited conversations can be transferred. Clarify ambiguous targets. Only the verified owner should call `harness_cancel` for the exact run. If still cancelling, use `harness_wait` until terminal. Audit any edits. If the owner is unreachable, report the last confirmed status, not a successful stop. Never send a prompt to the provider.
