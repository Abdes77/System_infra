STATUS: DONE

# TRST1S10 · Isolation hardening: the K1 cases of design section 5

## What was built

- `packages/server/test/isolation/tenant-restore.test.ts` (new): 10 cases titled `tenant restore: ...`.
  In every tenant database (`tenantDatabases()`), tenants A and B (`createTestTenant`) each hold a
  factory row (with parents) in every tenant table, and B also holds stage pages under the run
  ids that A's calls use. B's rows are compared by primary key, `xmin` and `md5(row::text)`.
  - put/swap for A with a row of B, in every table the functions accept: `wrong_tenant`. The
    swap case uses a page of A that holds B's row, written around the function. Put variants are
    refused too: a missing `tenant_id`, an upper-case id, a null id, B's rows mixed into A's, and
    a non-object. Nothing changes for A or B.
  - put, swap-replace and swap-merge with `audit_log`, `outbox`, `jobs_done`, `staff_access`,
    `restore_stage`, every `audit_*`/`outbox_*` table, `platform.tenants`, `jobs.due`,
    `pg_catalog.pg_class` and trick names (`"records"`, `tenant.records`, `records;--`,
    `records x`, `Records`, ...): `invalid_table`. A trick merged column: `invalid_column`.
  - `erp_client` and `erp_dispatch` calling the three functions: `42501`. `erp_admin` and
    `erp_client` running select/insert/update/delete directly on `tenant.restore_stage`: `42501`.
  - clear and swap for A under B's run ids: A's clear removes 0 pages, the swap answers
    `stage_missing`, and B's pages stay the same (`xmin` included).
  - `restore_swap` for A over every table it accepts, staged with A's own rows: every row of B is
    unchanged. As a control, A's content is the same afterwards.
  - the same swap staged with every row of B re-labelled as A's (rows that claim B's ids): every
    row of B is unchanged. As a control, A now holds B's record keys.
  - `snapshotTenantDb(A)` and `(B)` read a real fake-source capture (`erp_rstrun_*` copy) table by
    table: each handle reads no row of the other tenant. As a control, each reads its own seeded
    row. `restore_stage` answers `42501` (no admin grant). Writes fail: update, delete and insert
    answer `25006`, temp table `25006`, `set transaction read write` and
    `set_config('transaction_read_only','off')` answer `25001`.
  - auth phase: `planTenantAccess` on the snapshot's platform plus `applyTenantAccess` for A, then
    a forged plan of A that names every member and invitation of B (the dual user's included). B's
    members, invitations, sessions and organization keep their row text and `xmin`. The dual
    user is still B's owner with a session on B's host. As a control, A's own changes are made
    (new member removed, dual user lowered, new invitation deleted, A's sessions ended).
  - the last case closes the run copy, sweeps the tag and asserts that no capture or run copy of
    the tag is left. `afterAll` sweeps too.
- `packages/server/test/isolation-jobs/tenant-restore.ts` (entry extended):
  - B's and C's run rows are now compared with `xmin` and `xmax`. A run that is written, moved or
    locked `for update` fails the case.
  - `produced` reads A's `jobs.failures` by each event's outbox id. A's event must not fail. The
    four events that name B's or C's run (also with B's or C's tenant id in the payload) must each
    fail with `wrong_tenant`.
- No attack succeeded, so no product code changed and no migration was added.
- Mutation checks (done by hand, then reverted; `git diff` is clean on those files):
  - The `wrong_tenant` check removed from `restore_stage_put` in `erp_test`: the wrong_tenant case
    fails. The original definition was put back; owner, grants and `search_path` were checked.
  - The job's `and tenant_id = $2` dropped: the job case fails with "a run of B or C changed".

## Done when

- `pnpm verify` exits 0: it ran in the background. Its log ends with
  `Test Files 673 passed | 15 skipped (688)`, `Tests 25464 passed | 24 skipped`, `verify: ok`, `exit 0`.
- `pnpm test packages/server/test/isolation/tenant-restore.test.ts packages/server/test/isolation/jobs.test.ts`:
  `Test Files 2 passed (2)`, `Tests 29 passed (29)`. The 4 `tenant table restore_stage: ...` cases
  of `tables.test.ts` also run and pass (`-t restore_stage`: `4 passed`).
- `pnpm kpi:k1 --gate`: exit 0,
  `K1: 0 leaks (1127 cases, 0 failed; tenant tables covered 40 of 40; tenant procedures covered 88 of 88; tenant jobs covered 16 of 16)`.
  `restore_stage` is one of the 40 tables and `staff.tenant_restore.run` one of the 16 jobs.
- `node tools/kpi/validate.mjs --pass K1`: `validate: autobuild/kpi.json ok`, exit 0.
- After the tests, `select datname from pg_database where datname like 'erp_rstcap_%' or datname like 'erp_rstrun_%'`
  returns 0 rows.

Deviations:
- Besides `erp_client`, the cases also attack as `erp_dispatch` and check direct access to the
  stage table by `erp_admin`. Both are extra hardening beyond the brief.
- A's swap covers every table the owner function accepts (the manifest's `keep` tables
  included), not only the tables the engine stages. Counter tables are merged as the engine does.
- Decision recorded in `docs/DECISIONS.md`: a session on B's host whose active organization a
  dual member switched to A counts as A's. A's restore ends it, as TRST1S07 built it, because
  that narrows access to A. The case does not pin this either way.
- Rule 14 search: not applicable. This is platform-specific isolation test code; nothing was
  copied.
- UI: none (no `autobuild/UI_DEFERRED.md` line).

Skipped: none.

Fable owed:
| TRST1 | TRST1S10 | second look at the independent isolation review of the restore's K1 cases and their fixes (done on Opus at high) | git log --oneline --grep '^TRST1S10' |
