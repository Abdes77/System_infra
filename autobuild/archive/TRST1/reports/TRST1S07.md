STATUS: DONE

# TRST1S07 · Sign-in rows: narrow memberships, end sessions, no_owner_after

## Done when

- `pnpm verify` exits 0. Run in the background in full: `verify: ok`, `EXIT 0`; Test Files 670 passed | 15 skipped, Tests 25391 passed | 24 skipped. **Total time: 807 s (about 13.5 minutes)**, timed with `date +%s` before and after.
- `pnpm test packages/server-admin/test/restore` (the whole folder): `Test Files 7 passed (7)`, `Tests 96 passed (96)`, 22.7 s wall. `auth.test.ts` alone: `Tests 19 passed (19)`, Duration 10.16 s (within 60 s).
- `pnpm test:split packages/server-admin/test/restore/auth.test.ts`: `Tests 19 passed (19)`, Duration 12.37 s.
- `pnpm check:auth-imports`: `auth-imports ok: 753 files outside the sign-in folders`.
- No `erp_rstcap_%` or `erp_rstrun_%` database is left after the tests: `select count(*) from pg_database where datname like 'erp_rstcap_%' or datname like 'erp_rstrun_%'` gives `0`. `auth.test.ts`'s `afterAll` also checks `kit.leftovers()` is `[]`.
- Mutation check: when the excluded-user test in `planTenantAccess` was removed for a moment, "never adds back an excluded user" and "reports what it did" failed. The code was then put back.

What was built:
- `packages/server-admin/src/auth/tenant-restore.ts` is the only new code that names `auth` tables. It has three parts:
  - `roleRank`.
  - `planTenantAccess`: reads only. It reads A's members live and in `snapshotPlatformDb`, which of the snapshot's missing members still have an account, the invitations created after `at`, and the users holding a session of A.
  - `applyTenantAccess`: one `authDb('admin').transaction`, serialised per tenant by an advisory lock, so the organization row gets no lock. Each write is bound to `organization_id = A` (sessions: `tenant_id = A or active_organization_id = A`). Each write only applies while the row is still as the plan found it, so a second apply changes nothing.
  - `organization`, `subscription`, `user`, `account` and `verification` are never written.
- `packages/server-admin/src/restore/access.ts` has the rest:
  - `accessPlan` reads the excluded users from every provider registered with `registerRestoreExcludedUsers`, and the run's `restoreRemovedAccess`.
  - `accessLists` builds the report lists.
  - `noOwnerAfter`.
  - `authPhase` saves the plan in `phase_cursor`, then applies it, then writes `report.access`.
- Wiring:
  - `count.ts`: the access step of counting adds the plan's lists, writing nothing.
  - `engine.ts`: the check phase refuses `no_owner_after`; `RESTORE_PHASES.auth = authPhase`.
  - `swap.ts`: `AFTER_SWAP = 'auth'`.
  - A failure in `auth` keeps the run in `auth`, because it comes after the swap. The test proves the next call resumes it.
- The role order is written in `docs/DECISIONS.md` (`- TRST1S07: ...`), with three more TRST1S07 lines for the choices below.

## Tests (`packages/server-admin/test/restore/auth.test.ts`)

Setup: tenants A, B, C and G; user X belongs to both A and B; one capture "two minutes ago" (`at` = capture + 30 s). Cases:
- added member removed
- role raised after `at` lowered back
- role lowered after `at` kept (`rolesKeptLive`)
- removed member not restored
- removed member restored with `restoreRemovedAccess` (tenant C), and the higher role given back there
- deleted account not re-added
- excluded user not re-added, also with `restoreRemovedAccess` (the provider returns an upper-case id)
- new invitation deleted, old one kept
- every session of A gone, whether bound by `tenant_id` or by `active_organization_id`
- X keeps the B membership and both B sessions; every `auth` row naming B is unchanged (primary key, `xmin`, `md5(row::text)`), including the user and account rows
- the dry run writes nothing, and its `access` lists equal the real run's lists and what the run did
- `no_owner_after` refuses tenant G (ownership moved to a member added after `at`) and changes nothing
- the auth phase fails once (the provider throws): the run stays in `auth` with no error code, and the next call finishes it
- a repeated `auth` phase, run with the plan it applied, changes nothing and leaves the report as it was
- the role order

## Deviations

- **The `auth` phase runs in the same `advanceRun` call as the swap.** The time budget never stops a run between `swapping` and `auth`. The frozen `swap.test.ts` expects state `finishing` right after one budget-0 step from `swapping` (line 693). This also means a restored tenant's sessions end at once. `auth` is still its own saved state: a failure leaves the run in `auth`, and the next call resumes it (tested).
- **The report has a few more fields.** Besides the six lists the brief names, `access` also has `membersRestored` and `rolesRaised` (what `restoreRemovedAccess` gave back; otherwise no list shows it) and `appliedAt`. `invitationsRemoved` holds invitation ids, since invitations have no user id. The keys are in `ACCESS_LISTS`.
- **"Higher live role kept" read as "a lowered role stays lowered".** The brief's test name contradicts its own rule, because a live role higher than the snapshot's is lowered. The test is named "keeps a role lowered after the point (the higher role of the snapshot is not given back)".
- **Excluded users get nothing back.** They are never raised back to a higher snapshot role either, also with `restoreRemovedAccess`. That is stricter than "never re-added". Lowering applies to everyone.
- **Where `no_owner_after` runs.** It is checked in the engine's `checkingPhase`, not inside `checkRestoreGuards`, which has no run options. It is skipped when `tenant_absent_at` already refused (there is no organization to plan from); the frozen `guards.test.ts` expects exactly `['tenant_absent_at']`.
- **One read is not bound to A.** `planTenantAccess` reads `auth."user"` by the ids of A's snapshot members, to find deleted accounts. Every write statement is bound to A's organization id.
- **One test helper is in the test file.** The `auth` row helpers (`authState` and others) are in `auth.test.ts` itself rather than a new support file, since no other file uses them.
- Rule 14: no search was done. This is platform-specific sign-in and restore code, not a generic standard.
- Rule 16: no UI was built or deferred.

## Skipped

None.

## Fable owed:

| TRST1 | TRST1S07 | second look at the independent sign-in review of auth/tenant-restore.ts (memberships narrowed, sessions ended, B untouched) (done on Opus at high) | git log --oneline --grep '^TRST1S07' |
