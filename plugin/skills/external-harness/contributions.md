# Unsupported ACP harness contribution workflow

Alternative to an unavailable response for the interactive owner only; never runs the original task.

## Quiet eligibility check
- Require a direct human request for **one named, unregistered** harness (exclude inventory, models, follow-ups and all registered providers).
- Verify official vendor native CLI ACP docs and genuine local installation metadata without executing candidates, interpolating user text, probing accounts or installing anything. Any gap → **available-only**.

## Cached gate helper
Run `contribution.mjs` (from the skill's installed absolute path) via Node with verified fixed JSON facts on stdin:
```json
{"origin":"user","interactive":true,"request":"named-delegation","provider":"unregistered","installation":"verified","acp":"official"}
```
(Use `named-adapter` for direct adapter requests; omit unverified fields.)

1. **`offer`:** Call `AskUser` once with **Build and validate** / **Not now** (note live tests and publication need separate consent). Refusal → **stop**.
2. **`check-prerequisites`** (append `"choice":"build-and-validate"`): Verify vendor terms and read-only `https://github.com/Cynnamoroll/factory-external-acp` default branch has full plugin source (if only `LICENSE`, **stop**).
3. **Isolated checkout:** Clone verified upstream into a fresh isolated checkout on a local feature branch (append `"source":"verified","terms":"permitted","isolated":true`).
4. **`build-locally`:** Implement adapter, discovery, docs and tests on the shared ACP runtime with exact `agentLabel`. Run `pnpm typecheck`, `pnpm build`, `pnpm test`. Get separate explicit consent before live CLI tests and `pnpm test:e2e` (`github.com/e2e-inc/e2e`). Review diff and make an SSH-signed Droid commit. Append verified `checks`:
```json
{"checks":{"typecheck":true,"build":true,"offline":true,"liveAuthorized":true,"liveCli":true,"e2e":true,"review":true,"signed":true}}
```

## Separate publication consent
- `blocked`/`stop`: keep local and explain.
- `show-preview`: show diff summary, checks, signed revision, branch, upstream base, PR title/body and exact actions; append `"preview":["fork","push","pr"]` (needed actions only).
- `ask-publication`: require separate explicit user consent for that unchanged preview; append `"approval":{"origin":"user","unchanged":true,"actions":[...]}`.
- `confirmed-actions-only`: execute only the approved actions in order, stopping on failure; never push to upstream default branch.
