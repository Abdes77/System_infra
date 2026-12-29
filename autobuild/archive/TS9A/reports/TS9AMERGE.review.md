# Review of TS9A-MERGE: track TS9A (the reporting copy) on top of main 4a3dfb7e

This is the independent review that `docs/REQUIREMENTS.md` section 12 asks for. I did not see the
work. I read `git diff 4a3dfb7e HEAD -- . ':!autobuild'`, the merge (`git show --cc 53c6ad42`) and
the two repairs after it, and formed my own view. Only then did I read
`autobuild/reports/TS9A-MERGE.md`, and I checked its claims.

**Verdict: in my judgment this change may ship, provided the working-tree changes of this review
are committed with it.** Without them, finding 1 should hold it back.

I found:
- no way for one tenant's data to reach another tenant or a caller without the right;
- no way to write through a handle of the copy, and no audit lost or written twice;
- no place of the cap leaked, taken twice or not taken;
- nothing of main lost, reverted or weakened;
- no second implementation of something main already has.

I did find one real defect in how a copy is accepted (finding 1), a weaker one (finding 2), one
thing kept per database that a copy could share (finding 5), and protections that no test proved
(findings 3 and 4). All are corrected in the working tree, each with a test I saw fail without the
correction. Nothing is committed or pushed.

## Frozen contract files changed by this track

- `docs/contracts/tenancy.md` (`/home/user/System_infra/docs/contracts/tenancy.md`).
  **Verdict: accepted.** Against main it has five added lines and no changed or removed line.
  - §4.1, one sentence: the sentence of design part-32 §6 (row TS9A), word for word. It is true of
    the merged code. "Set up exactly as above" now also covers main's deadline and main's cap on
    database work per tenant, and a reporting read goes through both (proved below).
  - §9, four rows (`poolProbe(..., opts?)`, `reportingStandInEnv`, `setReportingProbeForTests`,
    `endReportingPools`): test seams, re-exported by `@erp/db/testing` only.
  - Every line main added to this file since the merge base is there. The record line is the merge
    line `docs/DECISIONS.md` 6015; its hash is the manifest's.
  - For the documents step, not a defect of the frozen file: the contract does not say that `fn` of
    a reporting read can run twice (the rerun), nor that `TenantDb` has the member `copy`.
- `packages/server/test/contract/preview-rights.test.ts`
  (`/home/user/System_infra/packages/server/test/contract/preview-rights.test.ts`).
  **Verdict: accepted. The helper is as strict as before for everything except the export's
  `asOf`.**
  - Only the helper `reads` changed: eight added lines, none removed. For an export that answered
    200 it takes `asOf` out of the answer, requires it to be an ISO instant (a missing `asOf`
    fails), and compares everything else. A non-200 answer is not touched. The statuses and the
    text of all four answers are compared as before; no expectation changed.
  - Proved: with the export made to answer one character more in a preview, six cases of this file
    fail (three per configuration storage).
  - The change is needed: `asOf` is the moment of the export's own call (SPEC Q32.6), so two calls
    never share it. Record line: `docs/DECISIONS.md` 6016, which names this report.
  - `packages/server/test/permissions/preview-draft-schema.test.ts` (not frozen) got the same
    helper change, with the same strictness.

`node tools/checks/frozen.mjs`: `frozen ok: 53 frozen files match the manifest`.

## Findings

### 1. A standby that was promoted was used as a caught-up copy (HIGH; corrected)

`packages/db/src/reporting.ts`, `checkCopy`, the branch `copy.recovery !== true` (now lines 209 to
216). Any server that was not in recovery was `usable`, lag 0, `asOf` now. That is right for the
local stand-in, which is the database itself. But a standby that was promoted, a branch or a
restored clone is not in recovery either, passes the proof of identity (same cluster identifier,
user and database name), and follows nothing.

Seen on the local standby after `pg_promote()`: `reportingState('main')` said `usable: true` while
a row written since was missing there. An export would then read data of any age with `asOf`
saying now, and the record store would check read conditions against rows of any age. The 300 s
of `docs/THREAT_MODEL.md` did not hold. There is no path to another tenant: row-level security is
the same there.

Changed: a server that is not in recovery is used only when it is the database itself, which is
the same `pg_postmaster_start_time()` on both URLs (`SERVER` line 159, `sameServer` line 166,
called at line 214). Otherwise the state is `reason: 'error'` and the read runs on the database
itself. The question is asked only about a server that is not in recovery, so the statements a
standby gets are the ones it got before. The stand-in and a pooler in front of the primary are
unchanged.

Tests:
- `packages/db/test/reporting.replica.test.ts` line 272: the standby is really promoted. It failed
  before the change with `expected true to be false`.
- `packages/db/test/reporting-identity.test.ts` line 151: the same rule in the default run.

Design 2.13 says "Not in recovery (the stand-in, 2.15): lag 0"; the stand-in still gets that. The
deviation is recorded in `docs/DECISIONS.md` line 6030.

### 2. A copy was accepted when only one side could read the cluster identifier (MEDIUM; corrected)

`packages/db/src/reporting.ts` line 137 was
`return mainId === null || copyId === null || mainId === copyId`. A copy has the catalog of its
database, so the role reads `pg_control_system()` on both sides or on neither. One side alone that
may not is another cluster, and it was accepted on user and database name alone.

Now `return mainId === copyId`: the same identifier, or neither side can read it. A host that
hides the function keeps working, as before. Test: `packages/db/test/reporting-identity.test.ts`
lines 125 to 149.

### 3. No test proved the lag limit (MEDIUM; test added)

With the comparison of `reporting.ts` line 224 replaced by `if (false)`, every reporting test of
`packages/db`, `tools/db/reporting.test.ts` and the K1 file passed. The suites force the state
`lag` through the probe, which goes round the arithmetic, and the standby suite only saw a standby
that was caught up.

`packages/db/test/reporting.replica.test.ts` line 171 now pauses the standby's replay as the local
superuser and writes on the primary. It checks two things:
- Behind and within the limit: the standby is used, the lag is above 0, `asOf` is its replay time,
  and the read does not see the row.
- Past `REPORTING_MAX_LAG_SECONDS`: the state is `lag`, and the read runs on the database itself
  and sees the row.

It fails with the limit removed, with `asOf` set to the time of the check, and with the lag set
to 0.

### 4. No test proved each part of the proof of a copy (MEDIUM; tests added)

The one existing case (a stand-in from the admin URL) is refused by two parts at once, so it
passed with either one missing. With the comparison of the user removed, all tests passed. With
the role-safety check removed, all passed. With the cluster identifier ignored (`return true`),
all passed.

- `packages/db/test/reporting.test.ts` line 274 has two cases in one: a URL of `erp_dispatch`,
  which passes the role-safety check, so only the user refuses it; and the client URL itself as
  the local superuser with the same user and database as its copy, which only the role-safety
  check refuses.
- `packages/db/test/reporting-identity.test.ts` covers the cluster identifier. The build machine
  has one cluster, so the statement that reads the identifier is answered or refused on one side.
  Every other statement runs as it is, and each case checks that both sides were really asked, so
  it cannot pass without the injection.

### 5. A copy reached at the database's own address shared what is kept per database (LOW; corrected)

`packages/db/src/tenant-db.ts`, `copyRouteOf`. The key of a transaction on the copy was the address
of its URL. A copy at another address had its own key, but the local stand-in, and any copy told
apart only by a parameter of the URL, had the key of the database itself. The flag of the logs
(`logTables`, kept 30 s per key) read in a reporting read would then have been used by saves of
the database itself.

No code reads that flag in a reporting read today, so nothing could go wrong yet. Now a copy's key
is `copyKeyOf` (line 350, used at line 384), never a database's. Test:
`packages/db/test/reporting-cap.test.ts` line 364; before the change the database itself read no
flag and took the copy's.

### Not changed, for whoever comes next

- A standby that follows a fork (in recovery, on another timeline) is not told apart from one that
  follows the database. That needs two faults at once; recorded in `docs/DECISIONS.md`.
- When neither side can read the cluster identifier, the proof is the role-safety check, the user
  and the database name only.
- The statements of the check of a copy have no time limit of their own. `withinLimit` answers
  `error` after 2 s, but a statement on a copy that never answers keeps one connection of the
  copy's pool until the network gives up, one more every 10 s. Reads run on the database itself
  meanwhile, and no place of a tenant's cap is involved.
- `rerunCause` judges whatever `fn` throws by its code. A lost connection of a transaction on the
  database itself, opened inside a reporting read, would be blamed on the copy: state dropped, one
  log line, one rerun. Harmless today.
- `fn` of a reporting read runs twice on a rerun, so it must only read. The export's do; TS9C must
  keep to that.
- `packages/db/test/reporting.test.ts`, "writes nothing", counts `tenant.audit_log` and
  `tenant.outbox` only; under `LOGS_TEST_FLAG=v2` a row would be elsewhere. The refusal itself (the
  `TypeError`, and `authorize` never ran) is what proves it, so I left it.
- `git stash list` shows one entry ("autobuild: TS9AS03 replaced by replan") from before this
  review. I did not touch it.

## What I checked and found right

1. **Tenant data reaching another tenant or a caller without the right.**
   - One prologue: one `.begin(` in `tenant-db.ts` (line 553). `app.tenant_id` is set with
     `set_config(..., true)` on either pool, so it ends with the transaction.
   - Only role `client` is routed to the copy (`copyRouteOf`, line 377). Any other role never asks
     for the copy's state and opens no pool of it.
   - Only the variable of the tenant's own database id is read, and the read uses the URL that was
     checked.
   - The export's second store is `createRecordStore({ ...deps, db: copy.db })` with the very
     objects of the request's store (`accessFor`, `packages/server/src/context.ts`), a preview
     included. `withAccess` sets `store` and `storeDeps` together, and nothing replaces one without
     the other. The columns come from the same `ctx.policy`.
   - A context without `storeDeps` (made by hand) reads with the request's own store on the
     database itself.
   - Kept answers: `readsCopy` keeps a store on a reporting handle out of the cache of ready
     computed fields and out of the totals memory, in both directions. I found no other data kept
     per process in `packages/records/src`; the rest are schema analyses.
2. **The cap and the deadline.**
   - The check of the copy runs before the place is taken. The place is taken once (`settlePlace`,
     line 468), held over the rerun, and given back in the one `finally` (line 510).
   - A rerun takes a place only when the outer transaction whose place it ran under has ended.
   - `TenantBusyError` (code `TENANT_BUSY`) is not a cause of a rerun, whether the cap refused the
     read itself or a transaction inside it.
   - `TransactionTimeoutError` is not a cause of a rerun; the rerun has its own deadline.
   - A transaction without the option runs main's path. The only difference is one more turn of
     the microtask queue before the pool is asked.
3. **Writes and audit.**
   - `runWriteTransaction` is the only caller with `read write` and refuses a reporting handle
     before any lookup. `commitChange` and `runOutboxTransaction` are its only callers. A wrapper
     of a handle is not from `getTenantDb` and is refused too.
   - `records.exported` is written once, after the file was read, with the request's handle. An
     export read again from the database itself ("still being prepared") is still recorded once.
4. **Main.**
   - `git diff --name-status 4a3dfb7e HEAD`: nothing deleted or renamed. No test, `expect`, skip
     or `minPassed` of main is gone.
   - `tools/accept/suites.json`: every suite and every `minPassed` of both sides is there. Two
     limits were lowered, both extras: `S096:test-packages/blocks/test/chat` and
     `S098:test-packages/blocks/test/print`, from 120 to 60 s. I measured 4.6 s and 2.1 s. Core is
     12,275 s of 12,600, all suites 16,200 s of 16,200 (my own sum).
   - `test:replica` has 120 s. With the two cases of this review it took 14 to 53 s here.
   - `docs/DECISIONS.md` and `docs/KPI_LOG.md` only gained lines at their end.
5. **A second implementation.** None found. Main has no standby tool and no reporting read; the
   export reuses the record store, the pools, `unsafeReason` and `inTenantTransaction`.
6. **Licences.** Nothing was copied; `THIRD_PARTY.md` needs no row.
7. **The merge report.** Its answers on the cap, the rerun, the export's store and the audit hold;
   I confirmed each by reading and by the proofs below. Its claim "kept per database" was true
   only for a copy at another address (finding 5).

## What I proved by breaking it

Each line names the protection taken out of the working tree and the tests that then failed. The
file was restored byte for byte each time, checked by hash.

| Taken out | Failed |
| --- | --- |
| the role check of `copyRouteOf` (any role on the copy) | `reporting.test.ts` (admin and migrator), `reporting-cap.test.ts` (admin not counted), K1 case 3 |
| the refusal of a reporting handle in `runWriteTransaction` | `reporting.test.ts`, `reporting-cap.test.ts` (every way to write), K1 case 2 |
| `if (place) return` (a second place on the rerun) | 12 cases of `reporting-cap.test.ts`, K1 case 8 |
| the release in `finally` | 14 cases of `reporting-cap.test.ts` |
| `TENANT_BUSY` counted as a lost connection | `reporting-cap.test.ts` (a refusal inside a read on the copy) and 6 after it |
| a place taken before the check of the copy | `reporting-cap.test.ts` (no place while the copy is checked) and 5 after it |
| no place for a read on the copy | 14 cases of `reporting-cap.test.ts`, K1 case 8 |
| `set_config('app.tenant_id', $1, false)` | `reporting.test.ts` (no tenant left), K1 case 1 |
| the whole proof of identity | `reporting.test.ts` (admin URL, other database), K1 case 7 |
| the database name in the proof | `reporting.test.ts` |
| the user in the proof | `reporting.test.ts` line 274 (new; nothing failed before) |
| the role-safety check in the proof | `reporting.test.ts` line 274 (new; nothing failed before) |
| the cluster identifier (the old rule; `return true`; differing identifiers let through) | `reporting-identity.test.ts` (new; nothing failed before) |
| the first URL of any database id used | `reporting.test.ts`, K1 case 4 |
| the lag limit; `asOf` of a standby that is behind; its lag | `reporting.replica.test.ts` line 171 (new; nothing failed before) |
| the same-server rule of finding 1 | `reporting-identity.test.ts` line 151; `reporting.replica.test.ts` line 272 before the fix |
| the copy's own database key | `reporting-cap.test.ts` line 364 (new) |
| a rerun after any error | `reporting-fallback.test.ts` and 10 more cases |
| the copy's store given an allow-all policy | K1 case 6, `csv-reporting.test.ts`, 3 of `csv-reporting-store.test.ts` |
| the copy's store given a copy of the policy | 3 of `csv-reporting-store.test.ts` |
| the audit written twice | 3 of `csv-reporting-store.test.ts` |
| the export answering one character more in a preview | 6 of `preview-rights.test.ts` (frozen) |
| `readsCopy` always false; then each of its five uses alone | `reporting-handle.test.ts`, the case of that use each time |

## Commands run

Before my changes: `pnpm test packages/db` exit 0, 110 files, 3,010 tests, 90 s. `pnpm test:replica`
exit 0, 3 tests, 42 s.

On the final code:

| Command | Exit | Result | Time |
| --- | --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | | 40 s |
| `node tools/verify.mjs --only lint` | 0 | | 4 s |
| `node tools/verify.mjs --only check` | 0 | 203 self-test fixtures | 67 s |
| `pnpm test packages/db` | 0 | 111 files, 3,019 tests | 64 s |
| `pnpm test packages/server/test/csv` | 0 | 9 files, 58 tests | 18 s |
| `pnpm test:contract packages/server/test/isolation/reporting-copy.test.ts` | 0 | 8 tests | 10 s |
| `pnpm test:contract packages/db/test/contract` | 0 | 7 files, 1,520 tests | 17 s |
| `pnpm test:replica` | 0 | 5 tests; standby stopped and removed | 14 s |
| the reporting and export tests under `ERP_TEST_ENV=split` | 0 | 6 files, 62 tests | 13 s |
| `pnpm db:reporting status` | 0 | | 1 s |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks in 2,518 cases | 186 s |
| `pnpm verify` (after `prune-test-tenants --all`) | 0 | 59,311 passed, 48 skipped | 1,190 s |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 recorded exceptions | |
| `node tools/checks/frozen.mjs --reviewed` | 1 | misses only this report (`docs/DECISIONS.md` line 6016) | |

`reporting-cap.test.ts` under `LOGS_TEST_FLAG=v2` passed (15 tests) before the last change to
`reporting.ts`; I did not run it again after.

Three things about how the runs went:
- The machine restarted once during this review, in the middle of a test run. Afterwards I checked
  the working tree against the hashes I had taken, started PostgreSQL again, and ran every command
  of the table from the start.
- I stopped two verify runs of my own shortly after their start, each time to change
  `reporting.ts` for finding 1. The one in the table ran to its end on the final code.
- No standby and no server is left running (`pnpm db:replica status`: not running).

## Files changed by this review (working tree, not committed)

- `packages/db/src/reporting.ts`, `packages/db/src/tenant-db.ts`
- `packages/db/test/reporting.test.ts`, `packages/db/test/reporting-cap.test.ts`,
  `packages/db/test/reporting.replica.test.ts`, `packages/db/test/reporting-identity.test.ts` (new)
- `docs/THREAT_MODEL.md` (the track's own row), `docs/DECISIONS.md` (four lines at the end)

No frozen file, no limit, no suite, no screen and no browser test was touched.

## Not checked

- The full browser suite, `test:split` and `test:legacy` as a whole, `kpi:k2` to `kpi:k7` and
  `perf:csv`. I did not run the stack's stand-in or `e2e/extras/csv.spec.ts`.
- A hosted read replica (Neon). Nothing hosted exists or was touched. Whether `erp_client` can run
  `pg_control_system()` there is for the first hosted run; if it cannot on either side, the proof
  is the weaker one named above.
- `tools/db/replica.mjs` and `tools/perf/csv.ts` beyond what the suites run.
- The record store on a reporting handle outside `list`, `get` and `totals`; the export uses
  `list` only.
