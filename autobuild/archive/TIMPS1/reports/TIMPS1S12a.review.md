# Review of TIMPS1S12a

Reviewed: the step's own diff, and the code it stands for (`git diff 556afb7fa HEAD -- . ':!autobuild'`). **No fault in the product code.** One condition was held by no test, and two texts were out of date; all three are repaired. No frozen contract file changed.

## Found and changed

1. **Medium, a missing test.** The restore must ask the tenant's preset for `ai.sends` when one side has no value of its own (`inheritedSends`, `packages/server-admin/src/restore/intake.ts`). With the preset ignored, all 24 tests still passed: no case told the preset (`names`) from the default (`examples`). A later change there could have loosened the setting unseen. `packages/server-admin/test/restore/intake.test.ts` has two more cases in the matrix: `examples` at the point against a stricter preset, and a tie, where the row stays as restored. The test of A now also compares when the administrator set the value (to the millisecond). Each addition was seen red with its condition taken out.
2. **Low, a comment the rename made untrue.** `planVersion` in `packages/api-contract/src/contract/intake/plan.ts` said "0 before the first plan". After a restore that is wrong, and a screen built on it would show a plan that is not there. Only the comment changed.
3. **Low, a document.** `docs/BUILD_REPORT.md` named F3 to F5 as open; TIMPS1-F6 is open too. The step's row names TIMPS1S12a.

## Conditions taken out, each put back

| Taken out | Result |
| --- | --- |
| the call of `keepSends`; `before` reading nothing; the live value always winning | red (4, 3 and 2 tests) |
| `updated_by` kept | red |
| the preset; `updated_at` kept | green before, red with the new tests |
| a tie going to the live value | red with the new tests; not tried before them |
| the first `return` of `keepSends` (both values equal) | green: it only saves calls to the platform |
| `intake_projects` in `REMOVALS`; the version in the audit entry of `intake.project.remove` | red (2 tests each) |
| the raise of `intake_projects.version`; the comparison in `refusePlanChange` | red (3 and 1 tests) |
| `s.project_id` in `nextSource` | red (2 tests) |
| the warning `column_not_used` | red: both new tests of `settled.test.ts`, which nobody had seen red, and one older test |

## Whole `pnpm verify`

Run twice, alone, because a test and a comment under `packages` changed:

- First run: exit 1 in 2,999 s, 1 of 116,622 tests failed: `packages/jobs/test/sleep-others.test.ts`, "sleep-drain-due" (`expected [0, 2] to deeply equal [1, 1]`). It is outside this track and nothing here touches `packages/jobs`. Alone it passed 3 of 3 times. I did not look for its cause; its owner should.
- Second run, same code: **exit 0 in 2,661 s**, 116,559 passed, 63 skipped, 0 failed. `.tmp/timps1-verify-TIMPS1S12.json` is now the copy of this run.

`autobuild/reports/TIMPS1S12.md` is not mine to change, so its `Verify:` line still gives the builder's own run (3,105 s).

## Checks of the plan

All 19 exit 0 after the last change of code. K2 24,015 of 24,015; K3 26.6 and 681.7 ms; K4 0 failed of 5,114 requests; K5 4.98 and 1.03 s; K6 54.4 ms and 326.92 kB; K7 70 of 70; the slow test of the mark 4 passed. K6 is now below the 56.6 ms of the branch's start, which speaks for noise in the earlier readings. These commands rewrote `autobuild/kpi.json` and `docs/acceptance/suites.json` and added rows to `docs/KPI_LOG.md`.

Also run, before my changes: the tests of the restore (`intake`, `swap`, `record-version`), `settled`, `collect`, `projects`, `isolation/intake` and the restore command: 292 passed.

## Only read

- The order in the swap: the hook reads the live value under the tenant's exclusive lock, before any row is replaced, and writes after the versions are raised. The row it updates always exists (`EMPTY_FORMS`).
- Every use of `planVersion` and `plan_version` in `packages`, `apps` and `templates`: none is left on the old column, none reads 0 as "no plan".
- The two new entries of `@erp/server` load only `@erp/settings-registry` and `@erp/db`. The database role of the restore may call the preset functions.
- The builder's HOWTO correction (a cancel ends such a run at once, the sweep after 8 days) agrees with `cancelRun` and `askOrEndStuck`.
- The readings of K1 to K3 and K5 to K7 in the S12 report against its logs, and "Before" against `kpi.json` at 1d977f9e2.
- `THIRD_PARTY.md`: nothing was copied, so no row is owed.

## Open, not repaired

- TIMPS1-F3 to F6, as recorded in `autobuild/FINDINGS.md`.
- The S12 report's "54 passed" for two restore files is in no log, as the builder says; both files pass in the whole run.
- K1 was not run again by itself. `pnpm test:e2e` was not run (out of scope).
