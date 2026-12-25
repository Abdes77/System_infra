STATUS: DONE

# TS9A-MERGE: main 4a3dfb7e merged into `claude/final-build-ts9a`

Merge commit `53c6ad42e5f29f9995e04c573f78e84cc0898d0b`, parents `5b3ab2ca` (track) and `4a3dfb7e`
(main). Two repairs follow it: `3e1fc43c` (an export without the store deps) and the commit "the
preview test compares exports without the moment of the call". Nothing was pushed. Line numbers
below are those of the last commit.

`git diff 4a3dfb7e HEAD` was read for removed lines: every line of main that is gone was replaced
by the code described here. No line of main's documents is gone except the two suite limits and
the two hashes named below.

## Conflicts and how each was settled

| File | Settled |
| --- | --- |
| `.env.example`, `package.json` | both sides, main's lines first |
| `autobuild/kpi.json` | main's entries; K1 and K2 then measured again |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first |
| `autobuild/FABLE_OWED.md` | both sides; the TS9A rows stand at the end of the first table, before the sections main added after it |
| `docs/THREAT_MODEL.md` | main repaired the three T21B rows itself, so its text is kept; the TS9A row stays and gained the cap and the kept answers |
| `packages/db/src/index.ts`, `packages/db/test/write-path/exports.test.ts` | both sides |
| `packages/db/src/tenant-db.ts` | see "The way into tenant data" |
| `packages/server/src/context.ts` | main's store options are built as `storeDeps` (line 264), the request's store from them (line 283) |
| `packages/server/src/procedures/csv.ts` | see "The export" |
| `tools/accept/suites.json` | main's list plus `test:replica`; see "Suite budget" |
| `tools/contract-frozen.json` | `pnpm contract:record` |

`docs/acceptance/suites.json` has main's entries. `docs/BUILD_REPORT.md`: the findings command
changed nothing. `pnpm-lock.yaml` merged without conflict; `pnpm install` did not change it.

## The way into tenant data (`packages/db/src/tenant-db.ts`)

There is one `.begin(` (line 540). A reporting read is a choice of pool inside `inTenantTransaction`
(line 439); the deadline, the prologue, the storage state and the scope are main's, on either pool.

- **Where a reporting read takes and gives back its place.** `settlePlace` (line 455) takes it, called
  at line 480 before the pool is asked. The one `finally` gives it back (line 497).
- **The rerun takes no second place and leaks none.** The rerun used to wrap `inTenantTransaction`,
  which would have released and taken again. It is now inside, so both runs are under one place and a
  waiter cannot slip in between. Line 493 takes a place only when the first run was nested under
  an outer transaction that has ended since; otherwise the rerun would run uncounted.
- **A refusal by the cap is no failure of the copy.** It is thrown at line 480, outside the `try` of
  the rerun. One thrown inside `fn` has code `TENANT_BUSY`, which `rerunCause` (line 415) does not
  name. No rerun, no `reporting.fallback` line, and the kept state of the copy stays.
- **The check of the copy cannot use up places.** `copyRouteOf` (line 360) runs before the place is
  taken; its statements run on the pools, outside `inTenantTransaction`. A slow check (2 s at most)
  therefore holds no place.
- **Read only.** `runWriteTransaction` (refusal at line 732) is the only caller with `read write`.
  `commitChange` and `runOutboxTransaction` (`markEventDone`, `settleEvents`, `failEvent`) go through
  it. `sweepCommands` writes through `commitChange`.
- **Kept per database.** `transactionDatabaseKey` names the address a transaction ran on, so a flag
  read on a copy at another address is not kept for the database itself.

Tests: `packages/db/test/reporting-cap.test.ts` (14, new) covers each point above;
`packages/server/test/isolation/reporting-copy.test.ts` case 2 gained the outbox-only writes on a real
event, and case 8 (A at its cap, B served) is new.

## The export (`packages/server/src/procedures/csv.ts`)

- The second store is `createRecordStore({ ...deps, db: copy.db })` (line 280), the very objects of
  the request's store: schema, effective policy (T07D), actor, unit, totals memory (T06A). A preview
  has the policy of 08cd4e27. `csv-reporting-store.test.ts` (new) checks identity for a plain
  request, a read-only and a live preview.
- The audit `records.exported` (T10B) is written with the request's own handle (line 299).
- T06C's shared rows and T07D's columns are main's code, moved unchanged into `readExport`.

**Kept or cached reads of main that would have seen the copy.** Two were found:

1. `readyCache` (`packages/records/src/store/computed.ts`) keeps "this computed field is ready" for the
   process, keyed by the schema object that both stores share. A copy behind would have filtered on
   values not there yet, and an old "ready" from a copy could have reached reads of the database.
2. The totals memory. The export never asks for totals, but its store holds the memory, and TS9C will.

A store on a reporting handle (`readsCopy`, line 147) now neither uses nor fills either
(lines 156, 188; `totals.ts` line 516) and reads the fields' states in the transaction that reads the
rows (`accessIn`, line 275; `list.ts` line 331, `totals.ts` line 547). To tell such a handle,
`TenantDb` has the optional member `copy`. Tests: `packages/records/test/store/reporting-handle.test.ts`
(new). Index readiness and live counts are read inside the page's own transaction and need nothing.
`reports.export` uses the request's store and stays on the database itself (TS9C).

## Changed beyond the conflicts

- The record store changes and `TenantDb.copy` above. `packages/db/test/reporting.test.ts` (this
  track's) expects the keys `copy`, `read`, `tenantId` of a reporting handle, before `read`, `tenantId`.
- An export the copy refuses as still being prepared (`field_not_ready`, `FILTER_INDEX_FILLING`) is
  read again from the start with the request's store (line 289): a copy may say so after the database
  is ready. Any other refusal is passed on.
- `storeDeps` absent: the export reads the database itself instead of throwing. Main's K2 matrix
  `part-07d.test.ts` builds its context by hand; 18 cases failed until this repair.
- Two tests of main compare whole answers of two calls as text. `asOf` differs per call, so their
  helpers check that it is an ISO instant and compare everything else as before:
  `packages/server/test/contract/preview-rights.test.ts` (frozen) and
  `packages/server/test/permissions/preview-draft-schema.test.ts`.

## Frozen files changed

- `/home/user/System_infra/docs/contracts/tenancy.md`: merged from both sides, merge record line.
- `/home/user/System_infra/packages/server/test/contract/preview-rights.test.ts`: the helper `reads`
  only; own record line. The brief did not name this file; CLAUDE.md allows the change with a record
  and a review.

**The review report must be named `autobuild/reports/TS9AMERGE.review.md`** (the check accepts only
letters and digits) and must list both paths.

## Suite budget

Main filled the 16,200 s exactly. Core is now 12,275 s of 12,600, all suites 16,200 s of 16,200.

| Suite | Before | Now | Measured |
| --- | --- | --- | --- |
| `test:replica` (added) | - | 120 s | 40.4 s |
| `S098:test-packages/blocks/test/print` | 120 s | 60 s | 2.9 s |
| `S096:test-packages/blocks/test/chat` | 120 s | 60 s | 4.3 s |

`kpi:k6` keeps main's 220 s. No suite or `minPassed` was dropped or lowered.

## Proof

| Command | Exit | Result | Time |
| --- | --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | 40 of 40 tasks | 54.5 s |
| `node tools/verify.mjs --only lint` | 0 | | 5.0 s |
| `node tools/verify.mjs --only check` | 0 | 203 self-test fixtures | 92.6 s |
| `pnpm test packages/db` | 0 | 110 files, 3,010 tests | 81 s |
| `pnpm test packages/server/test/csv` | 0 | 9 files, 58 tests | 29 s |
| `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` | 0 | 8 tests | 23 s |
| `pnpm test:contract packages/db/test/contract` | 0 | 7 files, 1,520 tests | 26 s |
| `pnpm test packages/records` | 0 | 2,782 passed, 4 skipped | 126 s |
| `pnpm test:replica` | 0 | 3 tests, standby stopped | 24 s |
| `pnpm db:reporting status` | 0 | `no reporting copy is configured` | under 1 s |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks in 2,518 cases | 254 s, again 227 s |
| `pnpm kpi:k2 --gate`, first run | 1 | 18 of 13,003 failed (`storeDeps`, repaired) | 78 s |
| `pnpm kpi:k2 --gate`, after the repair | 0 | 13,003 of 13,003 | 96 s |
| `pnpm verify`, first run | 1 | 2 of 59,350 failed, both in `preview-draft-schema.test.ts`, caused by this merge and corrected | 1,647 s |
| `pnpm verify`, final code | 0 | 59,302 passed, 48 skipped | 1,783 s |
| the reporting, export and store tests under `ERP_TEST_ENV=split` | 0 | 65 tests | 42 s |
| the same and `not-ready.test.ts` with `RECORDS_TEST_LAYOUT=legacy` | 0 | 87 tests | 13 s |
| `pnpm test:e2e e2e/extras/csv.spec.ts` (export through the stand-in) | 0 | 3 passed | 94 s |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 exceptions | |
| `node tools/checks/frozen.mjs --reviewed` | 1 | two lines, see below | |

The db, csv, contract and records runs were on the merge commit, before the two repairs; the final
verify covers the repaired code. Test tenants were pruned before each verify.

`frozen --reviewed` misses exactly this: `autobuild/reports/TS9AMERGE.review.md` (expected until the
review ran), and the merge named in `docs/DECISIONS.md` line 1281 (main's own line of 9 December).
The second is this clone: it is shallow, and a worktree of main here gives the same error.

Not run: the full browser suite, `test:split` and `test:legacy` as a whole, `perf:csv`, K3 to K7.

By mistake I ran `pnpm db:online --help`, which has no help and ran main's ten online steps on the
local `erp_dev`. They succeeded; nothing hosted was touched.

Deviations: the frozen helper change above; the retry of a "still being prepared" export and the
store's `readsCopy` rule are more than settling conflicts, for the reasons given.

Skipped: none.

UI deferred: none.

## Plan changes needed

TS9AS08:
- `pnpm verify` takes 1,647 to 1,783 s here; the suite limit and `verify_timeout_s` are 1,000 s. The
  `verify` suite and the step's gate will time out unless run as `autobuild/CHAIN_C.md` difference 8 says.
- `kpi:k1` has a limit of 240 s and took 227 to 254 s; main alone took 249 s in a worktree. It may time
  out, also as the extras `S097:kpi:k1` and `S099:kpi:k1` (220 s). For the chain session: the
  cause is main's growth.
- The start commit 336fbc57 no longer fits the comparison: main's own readings have a shell of
  319.71 kB against 299.52 kB then, so K6 would be "worse" without this track. Compare K3, K5, K6 and
  K7 with main 4a3dfb7e, in the brief and in the plan's check.
- Step 5 must also expect `TS9AMERGE.review.md`. `frozen:reviewed` needs a full clone
  (`git fetch --unshallow`) to pass.

TS9AS09:
- Its `pnpm verify` within 1,000 s has the same problem.
- ARCHITECTURE and HOWTO should also say: the place of the cap and the rerun under it; `TenantDb.copy`
  and that a wrapper keeps it (`{ ...db }`); that a store on a reporting handle uses no kept readiness
  and no totals memory; the retry of an export that is still being prepared; and that the audit is
  written with the request's handle.
- `docs/BUILD_REPORT.md`: name both frozen files, not `tenancy.md` alone. `FABLE_OWED.md`: this merge
  has no row yet.
