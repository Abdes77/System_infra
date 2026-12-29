STATUS: BLOCKED

TIMPAS01 is built, but `pnpm verify` cannot exit 0 while one protected test keeps the old list of feature keys. The AI task `intake.map` has its settings row, the feature key `intake.ai` exists (off, in no plan) and `packages/server` imports `@erp/intake`.

## What blocks the step

**File that must change:** `packages/api-contract/test/contract.test.ts`. `packages/api-contract` is in this step's `protect` list in `autobuild/plan.json`, so my edit was undone.

**Test that fails without it:** `feature keys > has core, builder, ... then the builder help key ai.builder, re-exported unchanged from @erp/config` (line 201).
`pnpm test packages/api-contract/test/contract.test.ts` exits 1, with `Tests  1 failed | 17 passed (18)`:

```
AssertionError: expected [ 'core', 'builder', …(62) ] to deeply equal [ 'core', 'builder', …(61) ]
    "ai.builder",
+   "intake.ai",
  ]
 ❯ packages/api-contract/test/contract.test.ts:203:40
```

**Exact change needed, two edits:**

1. In the expected list, add one entry after `'ai.builder',` (line 266), as the last entry:
   ```ts
         'ai.builder',
         'intake.ai',
       ]);
   ```
2. In the test title, replace `then the builder help key ai.builder, re-exported unchanged from @erp/config` with
   `then the builder help key ai.builder, then the intake AI key intake.ai, re-exported unchanged from @erp/config`.

Only the first edit is needed to pass; the second keeps the title true. Nothing is loosened.

**Why the step cannot pass otherwise:** the brief requires the key `intake.ai` at the end of `FEATURES`, and the test compares the whole list with `toEqual`. The brief's note that no frozen test pins the feature keys does not cover this file: it is not under `test/contract`, but the plan protects its whole package. So either `packages/api-contract/test/contract.test.ts` is taken out of the protection for this step (or the orchestrator makes the edit), or the plan changes. Later tracks or steps that add a feature key will meet the same test.

## Done when

1. `pnpm verify` exits 0: **does not hold** on the tree as it is now. The last full run ended `Test Files  1482 passed | 26 skipped (1508)`, `Tests  56659 passed | 48 skipped (56707)`, `exit 0` (`.tmp/timpas01-verify.log`), but it included the edit to the protected test, which has since been undone. No full verify was run after that, so the log's `exit 0` does not describe the present tree.
2. `pnpm test packages/server/test/ai/tasks.test.ts packages/server/test/intake/ai-map-wiring.test.ts`: `Test Files  2 passed (2)`, `Tests  26 passed (26)`.
3. `pnpm install --frozen-lockfile`: exit 0, `Already up to date`; `git status --short` is the same before and after.
4. Shared files hold added lines only. `git diff --numstat` (added, removed):
   `.dependency-cruiser.cjs` 1 0, `packages/config/src/features.ts` 5 0, `packages/server/package.json` 1 0, `packages/server/src/ai/tasks.ts` 3 1. The one removed line is the list `AI_TASKS`.
5. `Exists:`, `Shared files:` and `Frozen:` are below.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended `ok` (lint has 93 warnings and 38 infos and exits 0). They ran while the edit to the protected test was still in place.

## Verify notes

- First full run: 3 tests failed because of this step (the pinned feature key list, and two cases of `tools/seed/platform.test.ts`). The seed cases are fixed (see Deviations). The billing test support had already granted `intake.ai` to plan `standard` in the local `erp_test` database; that one row was deleted.
- Second full run: 1 failure elsewhere, `packages/server/test/isolation/definer-temp-types.test.ts` (`55P03 canceling statement due to lock timeout` at `feed.expire`). Alone it passed (6 of 6). Its log is `.tmp/timpas01-verify-2.log`.
- Third full run: all passed, with the edit to the protected test in place (item 1).

Exists:

Each was found in the code. All paths are under `packages/server/src/` unless written in full.

| Need | Used | Notes and corrections |
| --- | --- | --- |
| Column kinds, header match, type ranking, plan check | `detectColumns`, `matchHeaders`, `rankTypes`, `planSchema`, `planIssues`, `OpenItem` of `@erp/intake` (`packages/intake/src/index.ts`) | `proposePlan` is not exported yet, although autobuild/SPEC.md "Where the track starts" lists it. The briefs say TIMPKS09 brings it and TIMPAS04 checks for it first. |
| One structured model turn | `askModel` with `output`, `maxRetries: 0`, `timeoutMs` (`adapters/model.ts`) | `AskModelInput.tools` is required, so pass `{}`. `task` selects the settings. `timeoutMs` already bounds the whole turn, a fallback ask included. |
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

No frozen file is changed (`docs/contracts/**` and `**/test/contract/**` are untouched, and the `frozen` check passed). The grep of the brief found no frozen test that pins the list of AI tasks or feature keys; its hits in `packages/blocks/test/contract/define.test.ts` only refuse an unknown key. The test that does pin the feature keys is the protected one above.

## Deviations

- `packages/api-contract/test/contract.test.ts` (outside "Owns", protected): I edited it, the gate undid the edit, and it is left as it was. See "What blocks the step".
- `packages/server/test/billing/support.ts` (outside "Owns", not protected) grants plan `standard` every feature key it does not name. `intake.ai` was added to the names it leaves out, with a comment; without it the seed test finds nine features in `standard` instead of eight. One existing line changes (the last condition of the filter); other branches that add feature keys change the same line.

## Rule 14 and UI

No package or copied code was needed, and no search was made: the step is platform wiring. No UI is deferred.

Skipped:

None.
