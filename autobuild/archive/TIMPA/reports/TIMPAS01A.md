STATUS: DONE

The AI task `intake.map` has its settings row, the feature key `intake.ai` exists (off, in no plan) and `packages/server` imports `@erp/intake`. The work of TIMPAS01 was applied from `autobuild/failed/TIMPAS01.patch` and completed with the pinned key list.

Verify: exit 0

## Done when

1. `pnpm verify` exits 0: run on the final tree (`.tmp/timpas01a-verify.log`): `Test Files  1511 passed | 26 skipped (1537)`, `Tests  58648 passed | 48 skipped (58696)`, `verify: ok in 1639.7 s`, last line `exit 0`. Nothing was changed after it except this report.
2. `pnpm test packages/server/test/ai/tasks.test.ts packages/server/test/intake/ai-map-wiring.test.ts`: passes. Run together with `packages/api-contract/test/contract.test.ts` and `tools/seed/platform.test.ts`: `Test Files  4 passed (4)`, `Tests  52 passed (52)`.
3. `pnpm install --frozen-lockfile`: `Lockfile is up to date, resolution step is skipped`, `Already up to date`; `git status --short` the same before and after.
4. Shared files hold added lines only. `git diff --numstat` (added, removed): `.dependency-cruiser.cjs` 1 0, `packages/config/src/features.ts` 5 0, `packages/server/package.json` 1 0, `packages/server/src/ai/tasks.ts` 3 1 (the list `AI_TASKS`), `packages/api-contract/test/contract.test.ts` 2 1 (the test title; the other line is the new key).
5. `Exists:`, `Shared files:` and `Frozen:` are below.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended `verify: ok` (lint: 93 warnings, 38 infos, exit 0).

Exists:

Each was found in the code. All paths are under `packages/server/src/` unless written in full.

| Need | Used | Notes and corrections |
| --- | --- | --- |
| Column kinds, header match, type ranking, plan check | `detectColumns`, `matchHeaders`, `rankTypes`, `planSchema`, `planIssues`, `OpenItem` of `@erp/intake` (`packages/intake/src/index.ts`) | `proposePlan` is not exported yet, although autobuild/SPEC.md "Where the track starts" lists it. |
| One structured model turn | `askModel` with `output`, `maxRetries: 0`, `timeoutMs` (`adapters/model.ts`) | The input's `tools` is required, so pass `{}`. `task` selects the settings. `timeoutMs` bounds the whole turn, a fallback ask included. |
| Settings of a task, route | `taskSettings` (`ai/tasks.ts`), `routeOf` (`ai/route.ts`), `textModelReady` (`adapters/model.ts`) | `auth/router.ts` has another `routeOf`; it is not this one. |
| Usage | `countModelUsage` (`ai/usage.ts`), `UsageCounters`, `writeUsage`, `defaultUsageWriter` (`usage.ts`), `noteLocalUsage` (`limits/quota.ts`) | as expected |
| Credit and daily allowance | `quotaRefusal(…, 'ai.tokens_month')` (`limits/quota.ts`), `countDaily`, `DEFAULT_DAILY_REQUESTS` (`ai-limit.ts`) | as expected |
| Features, limits, billing stage of a tenant | `runtimeReader()` (`middleware/tenant-state.ts`) | as expected |
| Replaceable seams for tests | `aiStepHooks` (`workflows/ai-step.ts`), `inboxModelHooks` (`inbox/ai/model.ts`) | as the pattern to follow |
| Text as data, cutting | `aiStepUser` (`workflows/ai-step.ts`), `neutral` and `cut` (`knowledge/model.ts`), `ANSWER_MAX_CHARS` (`ai/builder-help.ts`) | `neutral` and `cut` are private; `workflows/ai-step.ts` has its own private `cut`. `aiStepUser` and `ANSWER_MAX_CHARS` are exported. |
| Own time bound | `bounded` (`knowledge/extract.ts`) | private |
| Stand-in | `setMockFixtures`, `MockStep.object` (`adapters/model.ts`) | as expected |
| Evaluation, cost | `packages/server/test/ai-eval/{case,runner,checks,cli}.ts`, `costOf` (`ai/prices.ts`) | `caseFolder` in `case.ts` throws for `intake.map` until TIMPAS05 adds its line. |
| Tables with known answers, scoring | `packages/intake/test/fixtures` (`FIXTURES`, `HELD_OUT`, `toTable`), `packages/intake/test/score.ts` (`scoreKinds`, `scoreMapping`, `mappingFailures`) | as expected |

Shared files:

```
Remote branches that change shared AI files and are not in main (read with git, 22 December 2026, 11:30 UTC, against main 1071cf86):
- packages/server/src/ai/tasks.ts: claude/final-build-tadw (chain E) only.
- packages/server/src/adapters/model.ts: claude/final-build-t13d (chain B) only.
- tools/ai-eval, packages/server/test/ai-eval: none.
- .dependency-cruiser.cjs: tadb, tadf, tadg, tadk, tadl, tadt, tadw (chain E); timpk, timpr, timpu1 (chain D).
T13E and T13F are in main. The clone is shallow: about 45 older branches have no merge base here and could not be compared; all but claude/final-build-tab1 have their run archived in main.
```

Frozen:

No frozen file is changed (`docs/contracts/**` and `**/test/contract/**` are untouched; the `frozen` check passed). The grep of the brief found no frozen test that pins the list of AI tasks or feature keys; its hits in `packages/blocks/test/contract/define.test.ts` only refuse an unknown key. `packages/api-contract/test/contract.test.ts`, which pins the keys, is not a frozen contract file and is this step's to change.

## Deviations

- `packages/server/test/billing/support.ts` (outside "Owns"): it grants plan `standard` every feature key it does not name, so `intake.ai` is added to the names it leaves out, with a comment. Two added lines, no existing line changed (the patch changed one; this is rearranged).
- `docs/DECISIONS.md` now has a second heading `## Final build, track TIMPA` at its end, because track TADF's section follows the first one. The lines of TIMPAS01 there stay as they were; the new lines correct the last of them.
- The test names and the header comment from the patch say TIMPAS01A instead of TIMPAS01.

## Rule 14 and UI

No package or copied code was needed, and no search was made: the step is platform wiring. No UI is deferred.

Skipped:

None.
