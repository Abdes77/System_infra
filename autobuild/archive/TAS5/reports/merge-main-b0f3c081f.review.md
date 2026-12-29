# Independent review of merge e87bddf13 (main b0f3c081f into TAS5) and its report 34e0d8e0d

**Verdict: PASS.** No blocking finding. Nothing of either side is lost, doubled or altered beyond the conflicts, no check is weakened, and no path of TAS5
was found that skips an access rule, hidden field, feature or tenant state main introduced. The reviewer did not see the work.

## Findings

| # | Severity | Where | Finding |
|---|---|---|---|
| 1 | low, not from the merge | `packages/server/src/procedures/screens-shared.ts` (`noteOpening`) | The opening note swallows every error, so also main's new "held up by the tenant's locks" (`isWriteHeldUp`). A link opened during the swap of a restore can answer only after the write's time limit, and that opening is then in no audit row, only in a log line. `sharedGet` does this on purpose for any failure. The report names `share` and `sharedRevoke` here (they answer `TENANT_BUSY`), not `sharedGet`. Read in the code, not provoked. |
| 2 | low | `autobuild/kpi.json`, K2 | The reading is main's (23830 cases) and older than main's new matrix files `part-15` and `part-36-reply-options`. K2 was not run on the merged code; the report says so. |
| 3 | note | the report, "Registers" | `VERSIONED` is a list of the tests (`packages/server-admin/test/restore/swap-support.ts:361`), not of the product. The conclusion holds: a test compares it with the catalog, and TAS5's tables have no column `version`. |
| 4 | note, open | `packages/server/test/background/lifecycle-sweep.test.ts` | See "The test that timed out once". Cause not found, here neither. |

## Checked

- **Lines, by script, for the four trees.** No file is in the result only and none is lost. Every file only one side changed is byte-identical to that side. In the 26 files both changed, each line's
  count is track + main - base, except: the new K1 reading, the counts and titles in `tenant-tables.test.ts`, the title in `contract.test.ts`, the count in `OPEN_QUESTIONS.md`, moved commas and
  `&&`, and two files of `autobuild/wip` that both sides deleted.
- **Lists, track / main / merged, none missing, extra or doubled:** tenant tables 132 / 133 / 135; feature keys 94 / 95 / 96; job registrations 38 / 37 / 38; notification kinds 16 / 14 / 16; schema exports
  113 / 114 / 116; client-role extras 210 / 215 / 217; keys left out of test plans 61 / 62 / 63 in both places; contract and procedure groups 55; frozen files 54. No catalog key is missing.
  `keep` is 67. The open owner questions counted one by one are 54.
- **Frozen contracts.** `permissions.md` is the track's, byte for byte, and main did not touch it; configuration, records and tenancy are main's. The four hashes match and `DECISIONS.md` has the record of 5.7.
  So no merge record is needed.
- **What main did not touch**, by diff: `server/src/{auth,api-keys,email,adapters,print,assistant,jobs}`, `context.ts`, `delegation.ts`, `permissions/src`, `config/src/resolve.ts`, the configuration loader,
  `limits/rate.ts`, `middleware/stage.ts` and `lifecycle/export.ts`. The basis of clause 5.7 is therefore the one that was reviewed with it.
- **`screens.sharedGet` and 5.7.** `openShared` calls `trimScreen` with the caller's configuration, policy, features and store, and drops the sender's texts for anybody but the owner. Records named in a filter go through
  `getMany` of the caller's store. That function is not changed by main's work on `list` (page query, cursors of a time). Main's three new blocks are not in `SCREEN_BLOCKS`, so they cannot be shared.
- **`sharedRevoke`, lock-exempt.** `stageRefusal` and the lock-exempt features are unchanged; it names `core`, so `assistant.share` does not stay on in a read-only plan. It writes only a share of the caller and refuses
  support sessions and previews. No `publicApi`, so no API key reaches it.
- **Portal.** Main's new limits and stage order are in the portal's own app, whose contract has no `screens.*`.
- **Restore.** Both tables are `keep`; main's new rule for events (`afterPoint`) sets a mail job aside when it was committed after the point, and the daily job then closes that share. The restore
  publishes a new configuration version, so a copy still waiting ends as `rights_changed`. A link shows what the restored rights allow.
- **Tenant export and deletion.** Still from the catalog; main's `leaveShelf` concerns import profiles only.
- **Money.** `minorDigits` and `formatMoney` of the print package take the platform's digits; a copy uses them.

## The test that timed out once

`lifecycle-sweep.test.ts`, "2,500 sweepable rows": passed three times of three here and once in a group, while a full verify was running in this tree. Neither side changed the test or the job. The one shared file main changed
on its way, `packages/db/src/tenant-db.ts`, only sets a flag and marks an error; it adds no statement and changes no limit. So nothing points at the merge. A slow neighbour is likely and not proven. If it comes again, look at what the
transaction waited for.

## Commands

| Command | Result |
|---|---|
| `pnpm test` on share, `not-compared`, `model-callers`, `records/test/owner`, `tenant-tables`, `shared-screens-table`, `contract`, `billing-stage`, `kinds`, `lifecycle-sweep` | 34 files, 788 passed |
| `pnpm test` on thirteen isolation files, assistant screens, portal `shared-path`, `rate-request`, four restore files, `list-time-paging`, `public` | 25 files, 2,438 passed |
| `pnpm test` on `db/test/contract/client-role` and `server/test/isolation/client-role` | 2 files, 27 passed |
| `pnpm test packages/server/test/background/lifecycle-sweep.test.ts`, three times | 4 passed each |
| `tsc --noEmit` in `packages/server`; `biome lint` on TAS5's server files and the resolved source files | exit 0; exit 0 |
| checks `frozen --reviewed`, `json-types`, `rollup-importers`, `migrations`, `imports`, `public-api`, `egress-only`, `script-sandbox`, `layout`, `pins` | exit 0 each |

Not run: full `pnpm verify`, full K1, K2, browser suites, slow tests; the report's K1 figures were not repeated. `tools/checks/run.mjs` and `verify-selftest.mjs` were not run. A full `pnpm verify` of somebody else began at
08:34:10 UTC, and these tests ran beside it until about 08:43: a time limit missed there in those minutes may come from this load. HEAD moved to 4fec8e3a8 (files of `autobuild/` only) during the review; it is not reviewed.

**Correction to `merge-main-b069e2035.review.md`:** its first command row names the client-role test, but the path given matched no test file, so that test did not run then. It passes on the present tree, which holds that merge.
