# TUI01, merge review of the server half, note 2: finding, not repaired

24 December 2026. **The wrong answer is still there.** A workspace on a plan that is not public is still told "Not in your plan" for a module its plan holds and staff switched off, or its trial leaves out. The repair needs work that was excluded from this task. No behaviour changed.

## Cause

`lockOf` (`packages/server/src/shell/locks.ts`) finds the plan in force only among `plans_public`. Nothing else the server loads says what a plan holds:

- `platform_api.tenant_runtime` answers the plan's features with staff's overrides already applied. "The plan lacks it" and "the plan has it, staff switched it off" are the same row.
- `billing_state` names what the trial offer leaves out, whether or not the plan holds it (the default offer always names `domains.custom`).
- `module_setting_presets_of` and `module_setting_preset_name` answer settings, not features. No other `platform_api` function reads `platform.plan_features`, and the client role has no right on the tables.

Checked with a temporary test (not kept) on a real non-public plan: `ctx.runtime`, the raw `tenant_runtime` row and the plan's preset were equal in both cases, apart from dates. In a trial `ctx.runtime` was equal too; only the raw row differed, because it holds the feature before the trial takes it out.

## Decision (recorded in docs/DECISIONS.md)

For a plan that is not public the answer stays `plan`.

- For: `docs/REQUIREMENTS.md` section 23 (a module not in the plan is shown with a lock), the task's condition that a non-public plan which lacks the module answers as before, and the existing test of it.
- Against: in the case of note 2 the sentence is false, and public plans are offered for something the workspace's plan already holds.
- The alternative is to say nothing whenever the plan in force is not public. It is never false, but takes the lock from every company on a plan of its own. It is one line in `lockOf` (`if (!inForce) return null;`) and reverses the existing tests of that case.

## What would repair it

1. Staff switched it off: one additive platform migration with a function that answers what the tenant's own plan holds, read in `middleware/runtime.ts` beside `billing_state`, under the same 30 s cache: no query more per request on a warm cache.
2. The trial: no migration. `middleware/runtime.ts` would keep the features from before the trial on `TenantState`; `lockOf` would answer `trial` with an empty `plans` (the contract and the client's page accept an empty list). Not done: the file is outside the files given to this task and is request-path code.

## Change

- `packages/server/src/shell/locks.ts`: comment only; it said that nothing is told of a switched-off module, which is not so for a plan that is not public.
- `docs/DECISIONS.md`: one line at the end of the TUI01 section.

## Tests added (they pass before and after; there is no test that failed first, because nothing was repaired)

- `locks.test.ts`: on a plan staff really did not make public, which lacks the module, `me.shell` and `shell.module` both say `plan`, in a trial too.
- `module.test.ts`: neither answer names such a plan or its price, in four cases (lacks it, lacks it in a trial, holds it in a trial, holds it and switched off). With a planted fault that treats the plan in force as known, this test and the existing one of `current` fail.
- A public plan and a trial of one were covered already and pass unchanged.

## Commands

| Command | Result |
|---|---|
| `pnpm test packages/server/test/shell packages/server/test/procedures/me.test.ts packages/server/test/procedures/me-navigation.test.ts` | exit 0, 9 files, 102 tests passed |
| `pnpm --filter ./packages/server typecheck` | exit 0 |
| `pnpm exec biome check packages/server/src/shell packages/server/test/shell` | exit 0, 15 files |

## Not verified

- `pnpm verify` and the browser suites were not run.
- No test asserts the wrong answer itself, so that the repair does not have to undo one.
- The two repairs above are proposals; neither was built or tried.
