---
description: Find available models without starting a delegated task
---

Use `external-harness` for discovery only (provider optional).

$ARGUMENTS

Call `harness_list` first (named provider, current provider, or `defaultProvider`). If unavailable or null, return only available names or “No supported ACP harnesses are available.” Stop without prompting, switching or invoking a harness.

Call `harness_models` and show returned models and advertised effort choices (or error). Never start a turn or change a preference.
