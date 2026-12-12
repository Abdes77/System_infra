# Plan review notes, track TRST1

Written by the planning agent (10 December 2026), then revised after review round 1.

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": the documents step TRST1S13 comes after the acceptance
  step TRST1S12a on purpose (the spec's order and the planner's instructions: acceptance, then the
  documents refresh of Q38.20, which reports the acceptance readings). TRST1S13 changes no code,
  so nothing it does can change a reading.

## Review round 1: findings and what was done

1. **Export break from S01.** TRST1S01 now owns `export.ts` and `export-delete.test.ts`: it skips
   `'restore_stage'` beside `DERIVED_TABLES` and leaves it out of the expected counts; its checks
   run `pnpm test packages/server-admin/test/export-delete`. TRST1S02 replaces the literal by
   `TRANSIENT_TABLES` (checked). The export item left TRST1S08.
2. **Crash between swap commit and run-row update.** TRST1S01: `restore_swap` refuses P0001
   `stage_missing` (before deleting) when a table of `p_replace`/`p_merge_max` has no staged page
   of the run (checked by grep on 3810). TRST1S06: the stage writes page `seq 0` of every table
   (maybe `'[]'`); the swap's `apply` first looks for a `tenant.restore.applied` audit row of the
   run and skips to the next phase if found; `swap.test.ts` stops after the swap commit (before
   the run-row update), after `auth`, after `finishing`, resumes, and compares with an
   uninterrupted run (one `applied` row, A never emptied). TRST1S06 now also covers Q38.6.
3. **Config versions reused after a restore.** TRST1S06 adds the built-in replay step
   `config.republish` in the swap: the greatest live version is read before the delete, and after
   the load the snapshot's configuration is published as a new version above it through the
   configuration store's own write path; test: warm loader at N+1, restore, publish, new document
   served. TRST1S06 appends a `- TRST1S06:` line to `docs/DECISIONS.md` that version numbers caches
   key on never go back (checked). **For the chain session:** add to design part 38, 2.4, that
   `config_versions`/`config_state` are restored and then republished above the live version
   (`config.republish`), so version numbers never go back.
4. **Unreviewed fixes after the review.** TRST1S12 now has `review: {opus, high}` with a section
   "Review (independent) of this step's own fixes" covering only its own commits
   (`git log --grep '^TRST1S12'`), ending at once when `Findings:` is none; its Fable line stays.
   TRST1S12a no longer owns any security code: engine, stage, swap, count, sources, auth,
   procedures, jobs, audit, contracts, config, `packages/db` restore/snapshot files and
   migrations are protected; a cause there ends `STATUS: BLOCKED` with a diagnosis so the rescue
   makes a reviewed fix step. It may touch `tools/rehearse/tenant-restore.ts`, the CLI's output
   lines and the files the tools write only.
5. **Command resume/cancel.** TRST1S09: `resume --run <id> --staff <email>` and `cancel --run <id>
   --staff <email>`, each checking the staff member, `tenants.restore` and the feature, writing
   `tenantRestore.resume` / `.cancel` staff audit rows with `via: command`; tests for each; a
   `- TRST1S09:` DECISIONS line that this departs from design 4.5 (checked). Review raised to
   opus/high with an independent section and a Fable line; TRST1S09 added to the lists of
   TRST1S12 and TRST1S13.
6. **Verify budget.** `verify_timeout_s` raised from 900 to 1500 (the last `pnpm verify` took 720 s).
   This departs from CHAIN's "about five minutes" guidance only as a timeout, not as a check: the
   verify command itself is unchanged. TRST1S03, S05a, S05b, S06, S07 and S11a now say in "Done
   when": at most one capture per test file, each new file within 60 s (other-tenants within
   120 s, scratch databases built and migrated once per file), and the report gives `pnpm
   verify`'s total time.
7. **Fake source across parallel test files.** TRST1S03: a capture records, as `comment on
   database`, the source database name and a caller tag; `fakeSource({ tag })` limits
   `window`/`open`/`sweep` to its tag; every test passes its own tag; no test sweeps without one;
   `restoreSource()` and the command use the tag `default`.
8. **`no_owner_after` vs earlier tests.** TRST1S05a creates the shared
   `packages/server-admin/test/restore/support.ts`: tenants through `seedTenant` of
   `@erp/server/testing` with an owner user, `created_at` backdated by at least 5 minutes as the
   migrator, captures with `takenAt` before `at`, a staff owner; later steps (S05b to S11a) use it.
   TRST1S07's check runs the whole folder `pnpm test packages/server-admin/test/restore`.
9. **`tenant_selftest` flake.** TRST1S02's `outside.test.ts` excludes schema `tenant_selftest`
   (committed by `packages/db/test/isolation-probe.test.ts`) beside `SCRATCH_QUEUE_PREFIX`, with
   the reason in the test (checked by grep).
10. **No fable in models.** `plan.models` is `["haiku", "sonnet", "opus"]`: the owner's rule of
    9 December 2026 (no agent on `fable` until the owner says so), so the retry ladder tops out at
    opus, effort capped at high.
11. **More independent reviews.** TRST1S03 (admin-credential snapshot reads, superuser copies),
    TRST1S04 (the Neon key; review already opus/high) and TRST1S10 (isolation fixes) got an
    independent section and a Fable line. Each step with a Fable line has a check that its report
    holds `| TRST1 | <step> |`; TRST1S12 checks the reports of S01, S03, S04, S06, S07, S08, S09,
    S10; TRST1S13 lists S01, S03, S04, S06, S07, S08, S09, S10, S12.
12. **S08.** Effort high. `pnpm kpi:k2 --gate` removed from TRST1S08 (it measures the record-store
    matrices only); the brief names `staff-roles/matrix.test.ts`, `coverage.test.ts` and
    `isolation/staff.test.ts`, which its checks run. TRST1S12a keeps `kpi:k2` and adds the suite
    `staff-roles` to its `accept:run --only` list.
13. **Job isolation entry.** TRST1S08 owns `packages/server/test/isolation-jobs/types.ts` and
    `packages/server/test/isolation/jobs.test.ts` and adds an optional `setup?(ids)` run before
    `events` (checked by grep).
14. **S01 isolation types and admin DELETE.** TRST1S01 owns `isolation-inputs/types.ts` and
    `isolation/definer-temp-types.test.ts`, extended with `'text[]'` only; the brief states that
    the platform default privileges already give `erp_admin` `DELETE` on the run table (needed by
    `deleteTenant`), nothing is revoked, and a test expects `SELECT, INSERT, UPDATE, DELETE`.
15. **S05 split.** TRST1S05a (run, lease, phases, `requestRun`, `cancelRun`, failure, audit, guards
    including the replay guards; `guards.test.ts`; `support.ts`) and TRST1S05b (`count.ts` and the
    report; `dry-run.test.ts`), S05b after S05a, both opus/high with opus/high reviews.
16. **S11 split.** TRST1S11a (integrate, opus/high, no review): `other-tenants.test.ts` on both
    layouts, through the app in process with `adminTestApp` and an injected staff session (no
    session rows), and through the command; the fingerprint is taken after all setup; the allowed
    new or changed non-A rows are listed by table (`platform.tenant_restore_runs`,
    `platform.staff_audit`, nothing else); no worker, only the restore job drained in process.
    TRST1S11b (build, sonnet/high, review opus/medium): the rehearsal and KR4.
17. **S12a.** Sonnet at high, `"skip_verify": true` (ab.mjs supports it; `accept:run` runs verify);
    the brief estimates about one hour of suites plus K3 and says to run each long command once.
18. **S12 context.** The brief starts with `git diff --stat`, reads the source diff without tests,
    fixtures and the frozen manifest, and opens tests only per design-5 item.
19. **S12 depends on TRST1S04** (and on TRST1S10, TRST1S11b).
20. **Earlier tests protected.** Each step's `protect` lists the test files of every earlier step
    (functions, coverage, snapshot, source, neon, guards, support, dry-run, swap, auth, procedures,
    `tools/tenant-restore/test`, `isolation/tenant-restore.test.ts`, other-tenants). TRST1S07 puts
    its `no_owner_after` case in `auth.test.ts`. TRST1S10 and TRST1S12 add new test files only.
21. **`@erp/db` surface.** The fake functions are reachable only through the subpath
    `@erp/db/snapshot-fake` (checked: `package.json` exports, nothing in `index.ts`).
    `snapshotTenantDb` refuses a `host` unless it equals the configured host or ends with a suffix
    registered by `registerSnapshotHostSuffix`; TRST1S04 registers Neon's; tests show a foreign
    host refused before connecting.
22. **No leak in logs.** TRST1S05b and TRST1S06 capture console and logger output during a run
    whose source fails with an error text holding `postgres://user:secret@host/db` and assert no
    `postgres://`, password or reason text appears (Q38.16).
23. **Full manifest check.** TRST1S02's inline `node --import tsx` check asserts all 13 `keep`,
    all 25 `restore`, `record_counters` `counter` with `next_value`, `restore_stage` `transient`
    and `files` `pageRows` 20 (tried against a stand-in module: it fails with the missing names).
24. **Role order.** TRST1S07 states `owner` > `admin` > `member`; a comma-separated role counts as
    its highest part; an unknown role ranks lowest; recorded in DECISIONS.
25. **Live test.** TRST1S04's live test skips only on a missing `NEON_API_KEY`; TRST1S11a adds the
    dry run of tenant number one to it, matching HUMAN_TODO 12.TRST1-1 (or adjusts that item's
    lines, three at most, which TRST1S13's check allows).

## Deviations from the spec's step outline (kept from the first draft, updated)

- TRST1S05 is split into TRST1S05a and TRST1S05b, TRST1S11 into TRST1S11a and TRST1S11b, and
  TRST1S12 ("review, accept") into TRST1S12 (the independent review, kind `harden`) and TRST1S12a
  (acceptance): `review` is not a step kind, and the review's fixes must pass before acceptance.
  The review's findings go in the step's own report `autobuild/reports/TRST1S12.md` (builder
  rule 11), not `TRST1S12.review.md`.
- TRST1S07 depends on TRST1S06 (the spec: TRST1S05): its `auth` phase sits between the swap and
  `finishing`.
- TRST1S11a is kind `integrate`: it runs the whole flow and reports the briefs that no longer match.
- The job's first isolation entry is in TRST1S08, not TRST1S10: once the job is registered,
  `packages/server/test/isolation/jobs.test.ts` (in `pnpm verify`) fails without one.
- `.env.example` lines are added where the code first reads them (`RESTORE_SOURCE` in TRST1S03,
  the Neon variables in TRST1S04).
- The export skip of `restore_stage` is in TRST1S01/TRST1S02, not TRST1S08 (finding 1).
- No step runs on Fable (owner, 9 December 2026); the reviews that would have run on Fable run on
  Opus at high by an agent that did not see the work, and each gives one line for
  `autobuild/FABLE_OWED.md`, which the orchestrator adds (builders copy it into their report).

## Names checked against the code (10 December 2026)

- `pnpm kpi:k1`, `kpi:k2`, `kpi:k4` (all with `--gate`), `pnpm accept:run --only ... --strict`
  with the suite ids `verify`, `test:e2e`, `test:split`, `check:selftest`, `frozen:reviewed`,
  `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `staff-roles`; `node tools/checks/frozen.mjs
  [--reviewed]`; `tools/checks/egress-allow.json`; `packages/db/test/tenant-rows.ts`;
  `pnpm test:contract`; `pnpm test:live <name>`: exist as named.
- `pnpm test:contract` alone runs every test (the pending list is empty); TRST1S01 runs it on
  `packages/db/test/contract`.
- The `split` target is reached with `pnpm test:split <paths>` (`ERP_TEST_ENV=split`).
- `objectStore()` is `@erp/server/adapters` (`packages/server/src/adapters/object-store.ts`).
- `overrides.set` of the spec is `overrides.setFeature`.
- `docs/HOWTO.md` has no section "Add a tenant table"; TRST1S13 adds it and the outside-table one.
- `docs/HUMAN_TODO.md` already holds item 12.TRST1-1; the live test runs with
  `pnpm test:live restore-neon`.
- The staff permission matrix is `packages/server-admin/test/staff-roles/matrix.test.ts` (suite
  `staff-roles`); `pnpm kpi:k2` measures the record permission matrices.
- Definer functions need an entry in `packages/server/test/isolation-inputs/definer-functions.ts`
  and the schema-qualified style of `docs/HOWTO.md` "How to add a definer function".
- `LOCAL_SUPERUSER` lives in the test-only `packages/db/src/testing.ts`; TRST1S03 moves it to a
  small `src` module that `testing.ts` re-exports.
- The first 12 hex digits of a `newId()` are its timestamp; run copies use the last 12.
- K3 "not worse than at the start" uses `node tools/kpi/k3-compare.mjs --base <parent of the plan
  commit>` after `pnpm kpi:k3`; K5 to K7 were at target at the start, so `--gate` is the
  "not worse" check.
