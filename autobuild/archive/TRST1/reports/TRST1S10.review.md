# TRST1S10 review (second try)

No changes needed.

## Why the earlier verify failed

The working tree held no change of the earlier review: `git status` showed only
`autobuild/state.json` (the orchestrator's), and there was no earlier review report. The tree is
the built commit 62bb035. The two failed `pnpm verify` runs in `autobuild/logs/TRST1S10.review.1.r1.log`
failed on two different tests. Both tests belong to earlier steps and both break under load:

- `tools/tenant-restore/test/cli.test.ts` (TRST1S09), "an unknown, a disabled and a support
  member are refused ...": expected 672, got 673. `auditRows()` counts every
  `platform.staff_audit` row of `tenantRestore.%` for any staff member. Another file running at
  the same time wrote one such row. The engine writes `tenantRestore.finished` whenever a run
  ends: the procedures, dry-run and swap tests do this, and so does the isolation-jobs entry of
  TRST1S08. This is a race in that test, not a leak.
- `packages/server-admin/test/restore/source.test.ts` (TRST1S03), "opens the latest capture ...":
  the 5 s default timeout ran out while it was making database copies. The next case then saw
  the copy that was left behind. The same timeout already failed in the TRST1S03, TRST1S04 and
  TRST1S06 runs (see `docs/DECISIONS.md` TRST1S04).

Both files are under "Do not change" for this step, so neither was edited. Both pass on their own
(`pnpm test packages/server-admin/test/restore/source.test.ts tools/tenant-restore/test/cli.test.ts`:
2 files, 32 tests passed). A full `pnpm verify` on the unchanged tree passed:
`Test Files 673 passed | 15 skipped (688)`, `Tests 25464 passed | 24 skipped`, `verify: ok`,
exit 0.

Seriousness: low. These are flaky tests, not wrong behaviour. A later step that owns them could
fix them: limit `auditRows()` in cli.test.ts to the staff ids of the file, and give the copy case
of source.test.ts an explicit timeout as its hooks already have.

## What was checked in the step

- `packages/server/test/isolation/tenant-restore.test.ts` (10 cases `tenant restore: ...`). Every
  tenant database has A and B, each with a factory row in every tenant table, and B has stage
  pages under A's run ids. The cases attack as the brief asks:
  - put and swap with B's rows give `wrong_tenant` in every table the functions accept. The put
    variants are also refused: a missing or null tenant id, an upper-case id, mixed rows, a
    non-object.
  - put, swap-replace and swap-merge with `audit_log`, `outbox`, `jobs_done`, `staff_access`,
    `restore_stage`, every `audit_*`/`outbox_*` table, the names outside schema `tenant` and the
    trick names give `invalid_table`. A trick merged column gives `invalid_column`.
  - `erp_client` and `erp_dispatch` get `42501`.
  - clear for A removes none of B's pages.
  - the swap for A, staged with A's own rows and with rows that claim B's ids, leaves B's rows the
    same by primary key, `xmin` and md5.
  - `snapshotTenantDb(A)` reads no row of B, and its read-only connection refuses writes. It is
    read against a real `erp_rstrun_*` copy.
  - the auth phase, with a real plan and a forged plan, leaves B's members, invitations, sessions
    and organization the same by row text and `xmin`, the dual user's included.

  Each case has a control (A's own row is read, A's changes are made), so a leaking build
  would fail it rather than pass by accident. The builder's mutation checks agree: with the
  tenant check removed from `restore_stage_put`, and with `tenant_id = $2` dropped from the job,
  the cases fail.
- `packages/server/test/isolation-jobs/tenant-restore.ts`: B's and C's run rows are now compared
  by row, `xmin` and `xmax`. The entry also checks each event's own `jobs.failures` row:
  `wrong_tenant` for the four events that name B's or C's run, no failure for A's own event.
  This meets the job item of the brief.
- `restore_stage` is one of the 40 tenant tables covered, and `staff.tenant_restore.run` one of
  the 16 tenant jobs.
- No product code changed, so no migration was added and no fix needed reviewing. No frozen
  contract file was changed. Nothing was copied, so `THIRD_PARTY.md` needs no change. The
  `docs/DECISIONS.md` line was added only at the end. No UI.
- One small difference: the TRST1S10 line in DECISIONS says a session counts as B's only when its
  active organization "is not A". `authOf` has no such filter, but no session in the case has
  B's tenant id with A as its active organization, so the comparison is the same. Not changed.

## Commands run (all pass)

- `pnpm verify`: exit 0 (above).
- `pnpm test packages/server/test/isolation/tenant-restore.test.ts packages/server/test/isolation/jobs.test.ts`:
  2 files, 29 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (1127 cases, 0 failed; tenant tables covered 40 of 40;
  tenant procedures covered 88 of 88; tenant jobs covered 16 of 16)`.
- `node tools/kpi/validate.mjs --pass K1`: `validate: autobuild/kpi.json ok`, exit 0.
- `erp_rstcap_%` / `erp_rstrun_%` databases left after the tests: 0.
