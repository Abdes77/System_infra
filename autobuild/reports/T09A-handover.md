# T09A: where the closing stands (23 December 2026, 16:15 UTC)

Branch `claude/final-build-t09a-a`. 16 of 16 steps done, run archived in `autobuild/archive/T09A`, main b97228fc merged
(T12F, T12G, TS6A, TS7A in it), the network allow-list holds for keys. What the merge did: `T09Amergemain.md` beside this.

Left, in order:
1. Independent review on Fable of `git diff b97228fce HEAD` with the merge commits, written to
   `autobuild/reports/T09Amergemain.review.md` (it must name docs/contracts/tenancy.md and docs/contracts/records.md).
2. K1, K2, K4 and `pnpm test:e2e`, `pnpm test:a11y`, the two `api-keys:*` suites on the merged tree; `frozen.mjs --reviewed`,
   `e2e-gate.mjs --reviewed`. Full verify: 72,613 passed, one 10 s hook of main (`tools/kpi/test/kpi.test.ts`) timed out.
3. Pull request `Final build, T09A: ...`, then "ready" with the Deploy line to the chain session of chain A.

Deploy: tenant migrations 0900 and 0902 and platform migration 0901, additive, run before the new code of client and admin
serves; no new variable, no start-up check, no online step.

This file is deleted when the pull request is ready.
