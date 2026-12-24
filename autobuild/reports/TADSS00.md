STATUS: DONE

Verify: exit 0 in 1016 s (1584 test files, 60578 tests)

`pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2,620 cases, 0 failed. Both ran in the main checkout on the reviewed code. Every other command below ran in a lane with a database of its own.

## Done when

- **`T`** (`pnpm test packages/server/test/advertising`): 24 files, 627 tests passed, exit 0.
- **`pnpm test packages/db packages/jobs`**: 3,511 passed, 3 skipped (no file of these folders was changed here), exit 0. It ran before the last edit of this step, the archive statement in `core/keep.ts`, which is in neither folder; the checks below ran after it, most of the planted faults before it.
- **`pnpm kpi:k2 --gate`**: 100% (13,003 of 13,003), exit 0; `autobuild/kpi.json` unchanged. **`pnpm kpi:k1 --gate`: not run, by order.**
- Isolation and permission suites (`packages/server/test/isolation`, `packages/server/test/permissions`, `packages/permissions`): 10,700 passed, exit 0.
- **`tads-checks.mjs`** `free`, `contract`, `clean`, `attacks`, `scope`, `attacks --step TADSS00`: each ok, exit 0. **Attack cases: 51 of 182 run**; none names this step.
- **`tads-checks.mjs tests`** with `free-half.test.ts` and the folder: ok, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0.
- 22 faults put into the code one at a time and put back: a test failed for each. One passed at first (`is true` in the cleaning); the test was widened and then failed for it, which also showed the join named below. The fault "page cursor lost" ended the run without naming a test: it stops the preparation of `free-half.test.ts`.

## What was mended

- **`clearFigures`** sorted every old row at each slice. It now finds the last day of the slice first and reads no later day. 500,000 old rows of 5 accounts, in a scratch database, one run each, PostgreSQL time of the statements:

  | Statistics | before | after |
  |---|---|---|
  | of an empty table | 120 + 180 ms, a sort of 28 MB on disk | 103 + 3 ms, nothing on disk |
  | analysed | 68 + 4 ms | 0.3 + 3 ms |

  With empty statistics the first statement still reads all old rows once; it keeps at most 1,000 of them. Timed in `psql` as `erp_client`, one slice and not a whole cleaning, without the archive part of the statement.
- The bound of old days was a timestamp. Under row security the index is not searched with that, so a tenant with little or nothing old would have had all its figures read. It is a date now.
- The archive joined accounts and sums and worked the sums out once for each account. No join now.
- `linear.test.ts`: no parallel plans; reading transactions are watched too; it covers accounts, limits, changes, owned and report. Rewritten without a join or lookup for each row: `updateAll` (journal), `figuresOf`, `ownObjects`, `notBookedMinor`.
- The list of removed objects in `core/keep.ts` leaves keywords out.
- **What is left was shown too high at TikTok**: `notBookedMinor` counted campaigns only, while the report and the booking of TADSS22c take the account's own figure where it is higher. It does so too now.
- **A new only account kept a limit of 0** when it came after the others were closed and the total had not changed. `rescaleLimits` gives it all, once.
- Doubles made one: the account lock of `figures-store.ts` and of the cleaning (`lockAccounts`), three "nothing to do" errors (`commitUnless`, `NoChange`), the list of platforms in `managed.ts` (`ADS_PLATFORM_KEYS`), the object kind of a reading's audit row.
- New `locks.test.ts`: records what each path really locks and compares it with the one order; it also holds the list of every `for update` of the folder. No cycle was found by reading or by the test.

Rule 14: no search; platform code of our own. Used what exists: `scratchDatabases`, `createTestTenant`, the factories of `packages/db/test/tenant-rows.ts`.

Provides: `accountsById(tx)` in `report/figures.ts`; `commitUnless<T, E>` (what `NoChange` carries may be another type); `free-half.test.ts`; `locks.test.ts`; docs/ARCHITECTURE.md, "Advertising: the server core (track TADS)"; docs/RUNBOOK.md, "Stop, seal or start advertising". No migration, no new export of a package.

Plan changes needed: ten points, by brief and line (lines of `autobuild/steps/` at `55b488b94`).
- **Every step that adds a `for update`** (14, 15b, 15c, 15d, 16, 17, 18a, 18b, 19c, 19d, 22b, 22c, 23): `locks.test.ts` is red until the statement stands in its list `LISTED`; add a case of the new path. A new table goes into `ORDER`.
- **Every step with a statement over many rows** (13, 14, 14b, 15b, 15c, 20a, 23): add it to `linear.test.ts`; nothing is joined there.
- **TADSS11b**, no line: after a connected account is written, `openLimit`, then `rescaleLimits` with `freeMinor` of `budgetTotal` when it is the only open account, not only the tenant's first (TADSS11a line 89).
- **TADSS13 lines 47 and 52**: "a preview may read without the lock" does not fit "`budgetTotal` is called by a preview too": that locks the funding and wants `lockSettings` before it and a writing transaction. Say that a preview takes the locks and rolls back, or reads the total otherwise.
- **TADSS15c line 47**: the order leaves out `ads_limits`: shares, then limits, then accounts. The section in docs/ARCHITECTURE.md is right.
- **TADSS18c line 36**: `locks.test.ts` does the comparison; only new paths are left to add.
- **TADSS22c lines 28 to 31**: the figure of a day must be the same as in `notBookedMinor`: put the rule in one place. `notBookedMinor` counts nothing for a correction of a day already booked, until it is booked again; say whether that is wanted.
- **TADSS25c**, "Errors carry codes only" (line 40): add `DAYS_NOT_KEPT` with `firstKept` as an error of the input. Line 44: `feeMinor`, `feePercent` and `termsVersion` are null when no fee is known, never 0. The forms have no place for "customers unknown" and "spending unknown" (a row without a figure adds up as 0), and `ceilingMinor` has no currency: decide before the screens.
- **TADSS26a line 45**: `limits.setCeiling` has no currency in its form, while `setCeiling` wants one; `schemas.ts`, where it stands, is under "Read" and not under "Owns".
- **TADSS33 lines 15 and 32**: the section and the runbook entry exist; add to them.

Merge notes: tried with `git merge-tree` against the branches as they stood on 24 December, about 02:40 UTC; nothing was merged, and each branch may have moved. This step itself changes no file that another track changes but `docs/{ARCHITECTURE,RUNBOOK,DECISIONS}.md` (added at the end: keep both sides).
- **TADK** (`claude/final-build-tadk-c`, `fba4db45d`): code joins without a conflict; only planning files of `autobuild/` conflict.
- **TADH** (`claude/final-build-tadh-c`, `0daab8404`, with the `main` of that day in it) conflicts in `.env.example`, `autobuild/kpi.json`, `packages/api-contract/src/schemas/index.ts`, `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/{platform,tenant}.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-tables.test.ts`, `packages/db/test/tenant/base-tables.test.ts`, `packages/server-admin/src/restore/outside.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`, `packages/server/test/isolation-inputs/platform-api.ts`, `vitest.config.ts`. These are lists: keep the lines of both, ours at the end. Difference 1: `AdsPlatformKey` stands in TADH's `contract.ts` and in our `ads-lists.ts`; keep one definition, ours, and export it where TADH did (the `string` becomes that type in TADSS05d). Difference 2: the alarm codes are the check of `platform.ads_alarms` and the type `AdsAlarmCode`; TADH's stay as they are until migration 4118 (TADSS05d).
- **TADY** (`claude/final-build-tady-c`, `7285cac26`) conflicts in `docs/THREAT_MODEL.md`, `packages/db/src/schema/platform.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/server/test/isolation/client-functions.test.ts` (keep both sides) and in `packages/server/src/advertising/{funds-port,share-port}.ts`. `funds-port.ts` differs only in comments and the place of one line: keep either. **Of `share-port.ts` keep ours**: TADY's lacks `look`. TADY's own locks (settings, months, funding) fit our order.
- **`main`** alone (`84d043c3e`) conflicts in the same kinds of lists (TADSS01 has the advice). After the merge run `linear.test.ts` and `locks.test.ts`.

Deviations:
- The brief's order of locks has no `finder_shares`; TADSS12a added it after `ads_funding`, and the section says so.
- `clearFigures` locks all accounts of the tenant, not only those with old figures: finding out which would read every old row. Only when something is old.
- `notBookedMinor` differs from TADSS12a line 58 ("campaign figure"). This and the change to `rescaleLimits` go beyond the four mends the brief names; both move what is shown or allowed for spending, so the reviewer should look at them first.
- `free-half.test.ts` commits the stop as the owner of the table, not through `pnpm ads:switch`, which is tested in `tools/test/ads-platform-switch.test.ts`.
- `clearOld` deletes old readings after changes, out of the order; it asks for no account after them. The test names this one exception.
- Lines for the choices are in `docs/DECISIONS.md`. No finding for `autobuild/FINDINGS.md`: no test outside the step was red.

Skipped: `pnpm kpi:k1 --gate`, the full `pnpm verify` and `tads-checks.mjs save TADSS00`, all by order. No check that needs an account or a key belongs to this step.

Size: code 252 lines added and 235 removed; tests 880 lines added, 559 of them in the two new files.
