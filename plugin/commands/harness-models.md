---
description: Find available models without starting a delegated task
---

Use the `external-harness` skill for discovery only. The provider is optional.

$ARGUMENTS

Call `harness_list` first. Use the named provider, otherwise the current conversation's provider or `defaultProvider` for a new request. If unavailable or null, return only available names or “No supported ACP harnesses are available.” Stop without prompting, switching or invoking a harness.

Call `harness_models` with the selected provider. Show only returned models and advertised effort choices, or a discovery error. A catalog is not runtime confirmation. Never start a turn or change a preference.
