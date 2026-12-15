# TRST1S06 review: stage, swap, outbox set-aside, counters, config republish, replay hooks, pointers

Reviewed `git diff 636217bf..e3544feb` against `autobuild/steps/TRST1S06.md`. I read `stage.ts`, `swap.ts`, the `engine.ts` wiring and `replay.ts`. I also read the parts of the existing code they depend on: `tenant_fn.restore_swap` and `restore_stage_put` in `3810_restore_stage.sql`, the transaction limit in `tenant-db.ts`, `writePatches` in `convert.ts`, `moveTo` in `object-store.ts`, and `rebuildPointers`. Then I read design part-38 sections 2.14 and 4.2.

## Problems found

1. **Missing test (minor), fixed.** The brief says staging "first clears stages left by earlier ended runs of the tenant" (`clearEarlierStages`), but no test covered it.
   - Change: in `packages/server-admin/test/restore/swap.test.ts` ("ends in needs_command ..."), a stage page is now put for T's earlier cancelled run before the new run stages. The test then checks that this page is gone once the new run reaches `swapping`.
   - Proof the test works: I removed the clearing loop in `stage.ts` for one run, and the test failed. `stage.ts` was then put back unchanged.

No correctness or isolation bug was found. The four points the brief asks the reviewer to check all hold:
- **No statement touches another tenant.** Every statement in the stage, the swap, the republish, the set-aside and the applied-row check is limited to `tenant_id = $1`. The swap runs on `getTenantDb(tenantId, 'admin')`, and the snapshot reads filter on the run's tenant. `rebuildPointers` is called with `{ tenantId }`. The KR2 test confirms B's key, `xmin` and md5 are unchanged for every row.
- **The never-rewound tables stay.** Only the `restore`, `guard` and `counter` tables of the manifest are passed on. `restore_swap` also refuses `audit_log`, `outbox`, `jobs_done`, `staff_access` and `restore_stage` itself. The test checks that the rows of the kept tables are unchanged.
- **A throw rolls everything back.** Everything runs inside one `commitChange`, and the test with a throwing hook proves it.
   - The design's section 4.2 says "a failure ends the run `failed`", so ending the run `failed` there (the builder's deviation) is consistent with it.
   - Only an end by the transaction limit (or `57014`) goes to `needs_command`.
   - When the code cannot tell whether the swap committed, it raises `SwapUnsettled`, which keeps the run in its phase.
- **A resume never swaps twice.** A per-run advisory lock is taken before the applied-row check, under read committed, so a waiting second swap sees the first one's `tenant.restore.applied` row. That row is in `audit_log`, a `keep` table the swap never replaces. `restore_swap` also refuses `stage_missing` once the pages are deleted. The stop simulated after the commit gives one applied row and the same report.

Other checks:
- **Paging and parsing.** Stage paging compares keys consistently: uuid and integer by value, other types as text with `collate "C"`. Every key value goes to the database as text, so no bigint passes through a JavaScript number. `stage.ts` and `swap.ts` contain no `JSON.parse`.
- **Config republish.** It follows the `writePatches` row pattern inside the swap transaction. The new version is max(live, restored) + 1, and the `config.published` event is written. The test proves the loader serves version 3 after the restore and version 4 after a publish.
- **Outbox set-aside.** It uses `created_at > at` and leaves `job.staff.*` alone. After a resume, the ids are found again by the exact `processed_at`. The test shows the set-aside mail is never delivered and the earlier one is.
- **Frozen files and licences.** No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step. Nothing was copied, so `THIRD_PARTY.md` needs no row.

Noted, not changed (outside this step, or a recorded decision):
- **Snapshot left open in `needs_command`.** A run waiting in `needs_command` keeps its snapshot open until the command resumes it. That is harmless, but a Neon branch stays up meanwhile.
- **Swap without a statement timeout.** The swap sets `statement_timeout` to 0 for its own transaction (recorded in `docs/DECISIONS.md`). The process's transaction limit and `idle_in_transaction_session_timeout` still bound it.
- **Tenant without configuration at the restore point.** In that case nothing is republished (`republishConfig` answers null), and a later first publish could reuse version 1. This is very unlikely, because a tenant is provisioned with a configuration and the restore point is never before its `created_at`.

## Commands run

- `pnpm test packages/server-admin/test/restore/swap.test.ts packages/server-admin/test/restore/dry-run.test.ts packages/server-admin/test/restore/guards.test.ts`: 3 files, 41 tests passed. After my change, `swap.test.ts` passed its 11 tests in about 22 s.
- `pnpm test:split packages/server-admin/test/restore/swap.test.ts`: 11 tests passed.
- `pnpm verify`: exit 0 (`verify: ok`, 669 files and 25372 tests passed, real 12m55s).
   - Two earlier runs each failed on one unrelated 5-second test timeout: first `F-14-logo-only.test.ts`, then TRST1S03's `source.test.ts`.
   - The cause was the local `erp_test` database. Repeated verify runs had grown it to 292 MB of live rows, and `source.test.ts` copies it 4 times within 5 s.
   - I dropped the four local `erp_test*` databases and recreated them with `pnpm db:setup` and `pnpm db:migrate --target test`. Verify then passed. No test was changed for this.
- No `erp_rstcap_` or `erp_rstrun_` database is left: the count is 0.
