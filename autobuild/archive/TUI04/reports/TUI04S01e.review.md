# TUI04S01e review

No fault found in the product code of the step. Five planted faults stayed green, so three behaviours the step
built had no test: I added the tests (two test files), changed no product source, and ran the full verify again.

Verify: exit 0

(Second run, alone: exit 0 in 2,861 s; 110,973 passed, 63 skipped; `tui04-checks verified TUI04S01e`: "exit 0 in 2861 s,
of the code as it is now". The first run, exit 1 in 2,935 s, had one red: `packages/server-admin/test/upgrades/upgrades.test.ts`,
"R17: plan lists what changes and what is kept ...", `Test timed out in 5000ms`. Cause looked for before the second run: R17 is
the first test of the file, neither the step nor I changed it, and it takes 429, 509 and 607 ms alone (three runs); in the red
run its neighbour "upgrades several tenants at once" took 2,047 ms instead of about 400, while
`packages/db/test/storage-default.test.ts` (16 s) and the two `publish-delegation` files (10 and 11 s) created and migrated
databases beside it; every later test of the file ran at its usual speed. The machine's load, so the verify was run again
alone, as section 6 says. Nothing was set aside, no limit raised.)

## What I found and changed

1. **Low, missing tests: what a rollout target says after its plan.** Three rules of the step were held by no test
   (planted faults F9, F17, F19 below stayed green): a `failed` target says nothing of the notices it was planned with; a
   target this tick upgraded takes the notices of that write, none included; a target another writer upgraded keeps those of
   its plan. Added to `packages/server-admin/test/upgrades/upgrades.test.ts`: "TUI04S01e rollout: a target that fails says
   nothing of what it was planned with, one whose own upgrade has nothing to say drops it, and one that another writer
   upgraded keeps it". Real database, the staff API and the real tick; the tenant switches its workflow off between plan and
   apply for the second case. Each of the three faults is red now.
2. **Low, missing test: a refused upgrade in the console.** Nothing held that the screens stop showing the plan's notice
   when `upgrades.apply` refuses (faults C2, C6, C6b stayed green: the page then said "The upgrade went through, but ..."
   under a refusal). Added to `apps/admin/test/upgrade-notices.test.tsx`: "an upgrade that is refused says nothing of the
   conditions it was planned with, on the review and on the page of several tenants". Red for each of the three now.

No other change. No protected path was changed by the step or by me.

## The repaired test (finding TADB-F9), `packages/server/test/procedures/number-pattern-access.test.ts`

The repair takes ids (the UUID shape, between word boundaries) out of the answer before `2019` or `R-0001` is looked for,
in the rows of `records.get`/`records.list` and in the CSV. It still turns red when the hidden value really leaks:

- Planted in `packages/records/src/store/get.ts` (`readAccessOrNull`): hidden values kept in the row under another key.
  The key checks before the repaired line still pass, and the repaired line is red on both storages:
  `expected '[{"id":"id","typeId":"id","ownerId":"…' not to contain '2019'` and `... not to contain 'R-0001'` (8 red of 18).
- Planted in addition in `packages/server/src/procedures/csv.ts`: the export writes those values into a cell without a
  header. The header checks pass, the repaired line is red: `expected 'id,np_title,np_region,np_by_region…' not to contain
  '2019'`, `... 'R-0001'` (12 red of 18).

What it no longer catches: a hidden value that stands inside a string of exactly the UUID shape. None of the four hidden
values of the file (`2019-07-04`, `INV-2019-07-0001`, `north`, `R-0001`) can. A timestamp cannot hold `2019` in one piece.
The other text checks of the file look for the whole number and need no repair.

## Planted faults (each alone, then removed; sha256 of every touched source file equal afterwards)

U = `role-condition-notices.test.ts` and `upgrade-check.test.ts` (104 tests), D = `upgrades.test.ts`, R = `test/rollouts`,
C = `apps/admin/test`.

| Fault | Red |
|---|---|
| The brief: the schema of `before` for both sides (the side after) | U 7 |
| the same, the other way: the schema of `after` for the side before | U 7 |
| The brief: the role's policy as built, not as the store applies it | U 8 |
| The brief: only one level of computed field (`shownBy`) | U 3 (1 by `reaches`; the hiding itself is `effectivePolicy` of `@erp/records`, any depth) |
| The brief: the branches left out | U 1 |
| The brief: the notice among the issues, at apply | D 3 |
| the same at rollback | D 2 |
| switched-off workflows judged | U 1 |
| what the condition reached before not asked | U 1 |
| the role as it is now, for the side before | U 2 |
| `reaches` on the policy as the store applies it | U 5 |
| a run as the triggering user judged | U 1 |
| `upgrades.apply` drops the notices; `upgrades.rollback` drops them | D 1; D 1 |
| `upgrades.plan` says them of an upgrade the checks refuse | D 1 |
| the rollout plan drops them; `rollouts.rollback` drops them; an empty list does not clear | D 1 each |
| F9 a failed target shows the notices of its plan | 0 before, D 1 now |
| F17 the target keeps the plan's notices after its own upgrade | 0 before, D 1 now |
| F19 another writer's upgrade clears the plan's notices | 0 before, D 1 now |
| the counts of `summary` not parted from the notices | 0: the output schema drops the member, the answer is the same |
| C2 the page shows the plan's notices as "went through" after a refused apply | 0 before, C 1 now |
| C6, C6b the review shows the plan's notices beside a refusal | 0 before, C 1 now |
| an unknown code not given the general text; names asked without `config.edit` | C 1 each |
| the review keeps the plan's notice after the upgrade; the rollback screen drops the notices | C 2; C 3 |

## `workflowUpgradeIssues` answers as before

The diff of `upgrade-check.ts` before line 649 is the header comment and two import lists; no line of the function or of
`shownBy`, `seenIn`, `schemaGives`, `holderOf` changed, and `publish-check.ts` only gained the word `export`.
`upgrade-check.test.ts` is unchanged and its 92 tests pass; every test of U asserts `workflowUpgradeIssues(input)` to equal
`[]` beside the notice. In production `roleConditionNotices` is asked only when the issues are empty.

## Callers and screens followed

- `conditionFields` (newly exported): `conditionIssues` (unchanged) and `hiddenConditions`. The functions of the same name
  in `@erp/config` and `assistant/screens.ts` are others.
- `planTenantUpgrade`: `upgradeOne`, `upgrades.plan` (`planOne`), `planCandidate` of the rollouts. `applyUpgrade`:
  `upgrades.apply`, `applyTarget` of the wave, `tools/seed` and `tools/perf/rollout-run.ts` (both read `ok` only).
  `rollbackUpgrade`: `upgrades.rollback`, `rollbackRollout`. `markApplied`: three calls, one with the notices.
  `summaryWithNotices`: `MARK_APPLIED_SQL` and the rollback's update. `rollout_targets.summary` is read only by
  `rollouts.targets`.
- `objectNamesOf` (was `workflowNamesOf`): `rollback.tsx`, `upgrade-notices.tsx`; no other importer.
- Outputs: `upgrades.plan` and `upgrades.apply` on `page.tsx` and `review.tsx`; `upgrades.rollback` on `rollback.tsx`;
  `rollouts.targets` and `rollouts.rollback` on no screen (the console has none; the runbook says to read the answer).
- Where a role's own condition is evaluated: I read `compileRule`, `targetRead` and `branchesOf`
  (`packages/records/src/store/condition.ts`) and `buildAccessPolicy`, `buildServicePolicy`, `effectivePolicy`. The
  builder's table holds. A run uses `buildServicePolicy`, the notice `buildAccessPolicy`; a probe of seven conditions
  with `user.id` and role variables shows the second keeps every field the first keeps, so the notice can say more, never
  less.

## Probes (scripts outside the repository, removed)

A tag rule that newly hides the field of the condition, or a field its computed field reads: notice. A role and workflow
both new, of staff alone: notice. A new workflow on an old role whose condition already reached: none (the brief, and
`docs/DECISIONS.md`). A role that loses a record type its computed field reads through a reference: notice. A formula that
does not plan: notice with empty `reaches`. A condition or `via` of a wrong shape: the configuration format refuses the
stack before either function is asked, so the notices cannot fail an upgrade that the checks pass.

## Section 6

- No form in this step. Client state: none beyond the console's query cache (configuration names, keyed by tenant and by
  planned, upgraded or rolled back); nothing in browser storage.
- Rule 14 and 15: nothing copied, no package added, `THIRD_PARTY.md` unchanged.
- Frozen contract file changed by the step: `docs/contracts/configuration.md` (§10.7; its record line is at the end of
  `docs/DECISIONS.md`; `node tools/checks/frozen.mjs`: "frozen ok: 54 frozen files match the manifest").
  `tools/contract-frozen.json` is the manifest written by `pnpm contract:record`. I changed no frozen file.

## Ran

- The step's tests before any change: `packages/server-admin/test/upgrades`, `test/rollouts`, the console test and the
  repaired test: 15 files, 220 passed.
- The gate's checks on the final tree: `pnpm test packages/server/test/workflows packages/server-admin/test/upgrades
  apps/admin/test packages/i18n` (50 files, 672 passed, 2 skipped); `pnpm kpi:k2 --gate` (100 %, 23,830 of 23,830);
  `node tools/checks/frozen.mjs`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each);
  the full verify twice (above); `tui04-checks verified TUI04S01e`.
- `pnpm test:e2e e2e/admin/upgrades.spec.ts e2e/admin/upgrade-review.spec.ts`: 5 passed (the builder had run them before
  his last change). Its servers stopped by themselves; none is left.
- Every planted fault and probe above. `git status` at the end: my two test files and `autobuild/state.json`, which was
  already changed when I started and is not mine.

## Only read

`docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`, `docs/contracts/configuration.md` §10.7 and the lines of `docs/DECISIONS.md`;
`packages/api-contract-admin/src/contract.ts`; the `en` texts (`ar-XB` is generated, its check ran); the header of
`workflows/principal.ts`; `api-keys/store.ts` and `procedures/webhooks.ts` where they judge a role. `pnpm test:a11y` not
run: no browser spec draws the notice, because `e2e` is protected for this step.

## Left as they are (for the chain session)

- **TUI04S01e-R1**, permissions (API keys and outgoing webhooks that act as a role, after a template upgrade or its
  rollback), low, not confirmed by a run. Who: the chain session decides; nothing is repaired here.
- The notice also speaks of a condition that compares the hidden field with `user.id` or a role variable, which a run
  never lets decide. Recorded by the builder in `docs/DECISIONS.md`; it says too much, never too little.
- `upgrades.plan` does not answer the workflow issues `upgrades.apply` refuses for (older than this step, in the
  builder's report). With this step such a plan carries no notice either, as the contract now says.
- `roleConditionNotices` builds the effective configuration of `after` a second time for every planned or upgraded tenant.
  Not measured; the place to share it is `planTenantUpgrade`.
