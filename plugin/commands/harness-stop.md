---
description: Stop the delegated turn in this chat or a named Workstream task
---

Use the `external-harness` skill to **stop**, never to start or continue. The optional target is a task or outcome:

$ARGUMENTS

Route to the linked wrapper or use the current chat's active turn. Clarify ambiguous targets. Only the owner should call `harness_cancel` for the exact run. If still cancelling, use `harness_wait` until terminal. Audit any edits. If the owner is unreachable, report the last confirmed status, not a successful stop. Never send a prompt to the provider.
