# Review: merge 702481b8f (T11F b230194b2 into TS6B dea26917a)

Independent review of what the merge decided: `git show --remerge-diff 702481b8f`, the 21 files both
sides changed, and the places where the two sides meet. The reviewer did not see the merge made.

Frozen file changed by the merge: `docs/contracts/tenancy.md`. Clauses reviewed: §1.7 (both sides
changed it), §2.5 (from T11F), §1.4, §3 and §4.1 (from TS6A), and the record lines of the hashes
8d39085f… and c6fc7394….

## Findings

1. **Serious for a later step, no harm today: how to clean up after a tenant move.**
   `docs/ARCHITECTURE.md` (T11A, "For TS6") tells the move to empty the old database with
   `purgeTenantBatch(tenantId, table, 1000)`. As built in both parents, that function takes no
   database: it empties the tenant in the database `platform.tenants.database_id` names. After a
   switch, or on the target of an aborted move, it would delete the live rows. No code calls it that
   way today, and I found no app code that changes a tenant's `database_id`.
   Changed: a warning in ARCHITECTURE and in the comment of `purgeTenantBatch`; no behaviour.
   **Open:** `docs/design/part-30.md` (Cleaning, Abort) and `autobuild/specs/TS6D/SPEC.md` (lines
   80 to 82) say the same, and a step may not edit them. TS6D needs a form that names the database
   and refuses the tenant's current one. TS6D must also keep a move and a running deletion apart:
   the database id is cached for up to 60 s per process.
2. **Medium: nothing tested the purge functions on a registry-only database.** The path needs a test:
   it deletes data, and T11F's own `purgeOrder` fails there. Added case 5c to
   `packages/db/test/registry/sealed-path.test.ts` (target `multi`, `b` known only by its sealed
   credential). It plants a row of every table with a factory for a tenant on `b`, for the same
   tenant id on `main`, and for a neighbour on `b`. Checked: without the key both functions throw
   `SealError`, no secret in the error, nothing deleted; with it, the counts deleted equal the rows
   planted, the tenant's tables on `b` are empty, and the rows on `main` and the neighbour's row
   counts are unchanged. The case fails with T11F's `purge.ts` and with the database id forced to
   `main` (both tried, then put back).
3. **Minor:** the mock of `datedPartsDatabaseIds` in
   `packages/server-admin/test/lifecycle/alert-rules.test.ts` was synchronous; it is async now, as
   the real function is. No assertion changed.
4. **Minor:** ARCHITECTURE's list of calls that go through `openTenantPool` and `tenantStatement`
   lacked `purgeOrder` and `purgeTenantBatch`; added.

## Checked, point by point

- **`docs/contracts/tenancy.md` and `tools/contract-frozen.json`: right.** Compared word by word with
  both parents and their base. §1.7 is the base text plus T11F's sentence (`EXECUTE` on
  `purge_order` and `purge_tenant_batch`) plus TS6A's (no privilege on
  `platform.database_credentials`). §2.5 equals T11F's; the other changed lines equal TS6A's.
  Nothing is missing or loosened. The manifest hash is the file's.
- **Record lines in `docs/DECISIONS.md`: true and in the form HOWTO asks for.** 6104 and 6117 are
  T11F's, unchanged. 6161 (8d39085f…): git merge eb361b814 of 22 December holds the file at
  57463036… and e71cd33e… and gives 8d39085f…; TS6A's merge line for 56d8b220… (6ce81225f) already
  uses e71cd33e… as a parent, so a change record is what HOWTO point 3 leaves, as T14E did (5606,
  5645). 6180 (c6fc7394…): this merge holds the file at exactly its two parents. T11F's own branch
  still has 6161 as a merge line: whichever track reaches `main` second must keep the change record.
- **`packages/db/src/purge.ts`: right.** Role `admin` in both calls. The database id comes from the
  caller (`purgeOrder`) or from the live platform (`purgeTenantBatch`); an unknown id or a credential
  that does not open throws and never falls back to another database. The tenant is a checked UUID
  and a bound parameter; the SQL function sets `app.tenant_id` and filters on `tenant_id` in both the
  delete and its inner select. `tenantStatement` sends again only after 28P01, before the statement
  ran. Like `purgeTenantData`, the calls do not run `hosting.enter`; the deletion reads the tenant
  through `getTenantDb` (which does) in its retain phase, before the first purge.
- **`packages/server-admin/src/lifecycle/alert-rules.ts` and `archive.ts`** (the prompt names
  `fleet/alert-rules.ts`; the file is under `lifecycle/`)**: right.** Every use of
  `datedPartsDatabaseIds()` and `configuredOf` is awaited. No list goes silently empty: when the
  registry cannot be read the call throws, the tick counts the error, and a rule writes and resolves
  nothing. One effect to know: an unreadable registry then also stops the archive of the databases
  the environment names, while `parts-tick.ts` falls back to them. It is visible and loses nothing,
  so I left it.
- **`finishArchiveRuns` reads the environment's databases only**, as DECISIONS says (TS6BS09a): a
  copied month of a registry-only database stays `copied` and is not dropped. No data is lost.
- **`index.ts`, `exports.test.ts`: right.** Both export lists and both allow-list entries are there.
- **Nothing lost.** In 17 of the files both sides changed (contract, documents, `package.json`,
  `.env.example`, code, tests), every line a parent added is in the merge, except §1.7, its manifest
  hash and line 6161. Outside `autobuild/`, only `purge.ts`, `alert-rules.ts` and `archive.ts` differ
  from T11F without a change of ours. The merge itself weakened no test or limit. Under `autobuild/`
  I only saw that T11F's own reports, steps and state were left out; I did not review the plan files.

## Commands

| Command | Exit |
|---|---|
| `npx vitest run` on `packages/db/test/{registry,hosting,lifecycle,write-path,dated}`, server `isolation/lifecycle` and `isolation/hosting`, server-admin `lifecycle` and `cron` (41 files, 411 tests), beside `biome check .` | 0, lint 0 |
| `ERP_TEST_ENV=split npx vitest run` on `sealed-path`, db `lifecycle`, server `isolation/lifecycle`, server-admin `lifecycle` (16 files, 159 tests) | 0 |
| `ERP_SLOW_TESTS=1 npx vitest run` on `purge-all.slow`, `delete-all.slow`, `archive.slow` (3 files, 7 tests) | 0 |
| `pnpm verify`, to its end, with all changes above (1542 files and 58,101 tests passed; 26 files and 48 tests skipped; 1707 s) | 0 |
| `node tools/checks/frozen.mjs` (before this report) | 0 |
| `node tools/checks/frozen.mjs --reviewed` (before this report) | 1: `T11FS01.review.md` missing (lines 6104, 6117), and this report (line 6161) |

`T11FS01.review.md` is on T11F's branch (seen at b230194b2; it names the contract file). The plan
files under `autobuild/` were being edited by another agent while verify ran.

## Verdict

**Approved**, with the changes above. Finding 1 must be in TS6D's briefs before TS6D is built.
