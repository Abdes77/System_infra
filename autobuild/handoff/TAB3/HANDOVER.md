# TAB3: closed by chain F, 31 December 2026 and 1 January 2027

Branch `claude/final-build-tab3-f`. Its pull request takes the place of 313 (chain A's branch `claude/final-build-tab3-e-f-a`, whose work it holds whole). 26 of 26 steps are closed; the run lies in `autobuild/archive/TAB3/`. What is left is the merge: the chain session does it. How the brake works: docs/ARCHITECTURE.md, "Tests of everything: limits, applying and going back (track TAB3)"; the readings: docs/BUILD_REPORT.md, "Final build, track TAB3".

## What is reviewed

| What | Report in `autobuild/archive/TAB3/reports/` |
| --- | --- |
| The guard | TAB3S07.review.md |
| Applying, watching, returning (on Opus; Fable's review is owed, autobuild/FABLE_OWED.md) | TAB3S14a.review.md |
| What is given out, and the track as a whole (Fable) | TAB3S14b.review.md |
| The contract changes | TAB3CONTRACT.review.md |
| The merge of `main` 2efc83bb8f in the guard's files | TAB3S14c.review.md |
| The merge of `main` 20ffb91152 in the guard's files | TAB3S14d.review.md |
| The join with bundle 23 | TAB3S14e.review.md |

After TAB3S14c only a comment in packages/db/src/platform-api.ts and a case in packages/db/test/platform-api-in.test.ts were added (its finding R4).

## Deploy

Migrations before the new code, all additive: platform 4320, 4321, 4323, 4325, 4326, 4327, 4329, 4380; tenant 4322, 4324, 4328. No variable, no start-up check. The feature key and every kind stay off.

## For the tracks behind this one (TAB4, TAB5, TAB6, TSI2, TPO5, part 44)

What part 44, section 8.1, asks of this track:

- **P7, the staff list of limits.** Each kind names its codes with `defineTestKind` (packages/server/src/experiments/kinds.ts); `saveLimits` (packages/server-admin/src/experiments/policy.ts) stores values with a revision; `policyOf` (packages/server/src/experiments/policy.ts) says whether the list is complete. Tests: packages/server-admin/test/experiments/policy.test.ts, packages/server/test/experiments/policy.test.ts.
- **P8, show staff first or apply.** `policyOf(kind).mode`, set with `setMode` for one kind or its family; an own mode wins, and an incomplete list always answers staff first. Setting the family takes away the own modes its kinds had, so an exception is set after the family. An automation that is not registered counts to the family `automation`. Same test files.
- **P9, applying and undoing by functions of the kind.** `registerPlatformApply` (packages/server-admin/src/experiments/applies.ts), `registerTenantApply` (packages/server/src/experiments/tenant-applies.ts). Tests: apply.test.ts and tenant-apply.test.ts in the `experiments` test folders.

To know before a kind is written:

- `ApplyFns.apply` gets `replaces` (design 7.3 and 10.1 show it without) and compares it again under the lock of its own thing, else `ExperimentError('changed_since')`; model: `swapFns` in packages/server-admin/test/experiments/apply-kinds.ts. Changes by hand take `lockSubject`.
- After `apply` the kind's `current` must answer the `ref` and `content` the test holds, else every watch ends `stopped`, `undo_blocked` (TAB3-R3). For up to 10 seconds after `finish` a process may give the old version.
- Test every fact of every limit (TAB3-F4). `facts` must not ask the registry for a region or an address: inside a start it is refused, on the safe side but without a reason (TAB3-R4).
- A platform kind needs `subjects`; `registerPlatformApply` has no package entry yet. Nobody but staff applies while a list is incomplete.
- Pages draw from `tenantArmsFor` with `pageArm`; `allowed` may come without `a` (TAB3-F9).

## Open findings, all low (autobuild/FINDINGS.md)

TAB3-F1 to F9, R1 to R4, R7, R10, R11, GATE-1; GATE-2 is a fault of `main`. Two low points for part 44 (V1, V2) are with the chain session, not written here, because the repository is public.

## Traps

- Counts by hand at a merge: alert rules 25 (fleet) and 38 (with the data lifecycle); tables a restore keeps 82 (77 in the second count), restored 70.
- KTB4-tick has little room under its 2,000 ms: read it again after anything is added to the tick.
