# Review: merge a909c34c5 (main b97228fce into TS6B 1dfc31f3c)

Independent review of what the merge decided: `git show --remerge-diff a909c34c5`, and the places where
both sides meet without a conflict. The reviewer did not see the merge made.

Frozen file changed by the merge: `docs/contracts/tenancy.md`. Clauses reviewed: §1.7 and §2.5 (T11F),
every other line in which it differs from this track's parent (all from main), its hash in
`tools/contract-frozen.json`, and the record lines of c6fc7394… and 9a3f15bc….
This review changed no frozen file.

Verify: exit 0 in 2177.8 s

## Findings

1. **Serious, repaired: the two download links wrote nothing in the tenant's log.** `lifecycle.exportLink`
   and `lifecycle.archiveLink` left a row in `platform.staff_audit` only.
   - T12G's rule, by its letter (Q12.119) and by its check, is about a staff request that *opens a tenant
     database*. The links open none, so `logged.test.ts` could not see them.
   - The owner's rule is wider and wins: `docs/REQUIREMENTS.md`, "Every staff access is recorded in the
     audit log ... the tenant's admins ... can see the log". T12G's own outcome says "every staff touch of
     a workspace's data".
   - The merge made the gap. On main one download was one `tenants.export` with one row. With T11F any
     staff member with `tenants.write` can download the same file again for 7 days, and a retained audit
     file for years, unseen by the tenant.
   - Changed in `packages/server-admin/src/procedures/lifecycle.ts`: the row is written through
     `staffTenantDb` before the link is made: `staff_access.export` for `exportLink`,
     `staff_access.audit_read` for `archiveLink`. Without the row there is no link. A refused call
     (`not_ready`, expired, removed) writes none, so the Overview page's polling adds one row per download.
   - A deleted tenant: its retained file is still linked, recorded in `platform.staff_audit` only, because
     its log is gone. Whether the tenant exists is read from the live platform row. The database id is
     cached for a while after a deletion, and a row written through it would stay behind.
   - Tests in `packages/server-admin/test/tenant-access/logged.test.ts`: both links among the logged
     procedures, one row per link, none for a refusal, no link when the row fails, the deleted tenant, and a
     source guard on every `.signGet(`. Trusting the cached id instead makes the deleted-tenant case fail (tried).
   - Two tests compared the archive with the row counts read *after* the link. They now read them before it
     (`export-delete.test.ts`; `stack.slow.test.ts` with `export-support.ts`). No assertion was loosened.
   - `docs/ARCHITECTURE.md` (table of accesses, and T11F's openers, which it did not name) and one line in
     `docs/DECISIONS.md`.
2. **Low, repaired:** `.env.example` said the CI job runs `pnpm db:migrate --all`; it runs
   `pnpm standby:migrate --all`.
3. **Low, repaired:** nothing tested what `--all` does with a pending type move in a registry database. Added
   a case to `packages/db/test/migrate/all.slow.test.ts`: it is named as skipped and stays pending. In the same
   file a comment had come loose from its function; put back.
4. **Open, for TS10B (please add to `autobuild/FINDINGS.md`): a type move in a registry database is never made.**
   Neither a release nor the hourly `pnpm db:migrate --generated` reaches it, because the phase reads the
   environment's databases only. It prints one `skipped` line, ends `generated ok, 0 applied, 0 failed` and
   exits 0, so **a release goes out with it undone and nothing turns red**. System-column parity of generated
   tables there is left out without any line. No harm today: nothing writes a type move yet (FINDINGS, the
   TS7A and TS10A bundle), and an undone move leaves the records where they are. I kept the merge's decision:
   reaching those databases is new behaviour, and the hourly run would need it too.
5. **Open, for this track's documentation step:** `docs/HOWTO.md` line 1797 still says "`--all` comes with TS6B"
   and that each further database needs its own secret in the CI job.

## Checked, point by point

- **`tenants.export`: right.** The row comes after the checks of the tenant and before `createOperation`, on
  role `admin`. A failed row leaves no operation and no staff row (tested). An export refused `operation_open`
  still leaves a row, which records the attempt.
- **The reasons in `logged.test.ts`: all true.** `tenants.export` is the only caller in `src/` that creates an
  export operation. `readRetainedRows` is used by the deletion only. The archive runs in the tick and copies the
  tenant's log into the same tenant's files.
- **`packages/db/src/migrate.ts`: right.** Platform first, then the tenant databases, then the phase, which takes
  the same advisory lock per database. One failed database: the others are done, the phase does not run, exit 1.
  `--database` leaves the phase out; `--generated` with `--all` or `--database` is refused before any connection.
  Without the flags it behaves as on main. An item of the phase that fails does not block a release (TS10AS06).
- **The release: right.** `standby:migrate --all`, then the gate, both under the secret's `if:`; without
  `MIGRATOR_PLATFORM_DATABASE_URL` every step is skipped and `deploy` refuses. `deploy` needs `migrate`.
  - `standby:migrate --all` without a standby is the same `migrate()` call, and exits 1 for a failed database.
    With one, `--all` goes to the primaries only, and a registry database without a standby stops the run before
    the first stage, naming ids. Until TS7C such a row blocks every release while `STANDBY_URLS` is set; the
    message says so.
  - `ci-workflow.mjs` keeps every rule of both parents: `--all`, the gate after it, no `db:migrate` in any form,
    the four secrets in the job's own `env`. The fixtures that only one parent had are there; I compared the four
    about `migrate` and one trigger fixture with the real workflow, and each differs where it should.
  - No message carries a URL or password: failures are fixed sentences with an id and a code, and the standby
    command cleans every line. The tests assert it.
- **`docs/contracts/tenancy.md`: right.** Compared word by word with both parents: against main only T11F's
  sentences in §1.7 and §2.5 are new; against this track only main's lines are. The hash is the file's.
- **Record lines: true and in HOWTO's form.** 9a3f15bc… is a merge line of exactly the two parents' hashes.
  c6fc7394… is now a change record, because main's line d357a762… already names 56d8b220… as a merge parent; its
  clauses, reason and review file are right.
- **Nothing lost.** No file that is new in either parent is missing; the 250 files gone since this track's parent
  were already in the base and are absent in main too (its clean-up). In the files both sides changed, every line
  a parent added is in the merge, except lines rewritten for the join, main's removed `exportTenant` (format 1)
  and one KPI reading. No suite, limit or check was lowered.
- **`all.slow.test.ts`: still exact**, whole results and whole last lines, with the phase's answer and line added.

## Commands

| Command | Exit |
|---|---|
| `pnpm verify`, to its end, with all changes above (1807 files and 72,571 tests passed; 27 files and 50 tests skipped) | 0 |
| `pnpm typecheck`; `pnpm lint` | 0; 0 |
| `ERP_SLOW_TESTS=1 npx vitest run` on server-admin `lifecycle`, `export-delete`, `tenant-access`, `overrides`, server `isolation/lifecycle`, and `all.slow` (26 files) | 1: only my new case in `all.slow` (its set-up); repaired, next row |
| `ERP_SLOW_TESTS=1 npx vitest run` on `all.slow`, standby `migrate`, `migrate.slow`, `migrate-all.slow`, `no-leak.slow`, `tools/db`, `ci-workflow` (17 files, 260 tests) | 0 |
| `node tools/checks/frozen.mjs` | 0 |
| `node tools/checks/frozen.mjs --reviewed` (before this report) | 1: only `T11FS01.review.md` missing (lines 7837, 7850) |

An earlier run failed in the two archive tests of finding 1, before I corrected them. TS6B-F1, F2 and F3 did not
occur in `pnpm verify`. Plan files under `autobuild/` were being edited by another agent meanwhile. Not run:
`pnpm test:e2e`, and the standby's other slow files, whose code is main's unchanged.

## Verdict

**Approved**, with the changes above. Finding 4 must be settled before product code writes a type move.
