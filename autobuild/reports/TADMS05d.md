STATUS: DONE

# TADMS05d · One correction of our tables, and what the wave needs

Every "Done when" item holds. Built in lane 1: no `save`, no full verify, nothing committed. After the first report the column `accepted_note` was added on the coordinator's decision; the results below were made again with it, except the two planted faults (import rule, type test), the separate `check:licences` and `check:imports` (they ran again inside `check`) and the wide test run of 43 files.

## Done when

- **A database made empty and one migrated from `main` have the same catalog; both migrates pass twice.** One scratch database was migrated from empty. Another got the migrations of `main` (`fccd63fb6`, no file of ours) and then this checkout's, so 4120 to 4126 ran after everything else. `pg_dump --schema-only` of both: 38,624 lines, equal byte for byte. `pnpm db:migrate --target test` and `pnpm db:migrate`, each run again after the rebuild: exit 0. The comparison was a script of this session, not a test in the repository.
- **Each new check refuses its wrong value; an old form of a row is accepted.** `ads-managed-tables.test.ts` (4120) and `ads-daily-look.test.ts` (4123). "no check is without a bad row" holds for every check of 4120. The old form of a row is the factory's row and the old invoice line, both unchanged; their defaults are read back.
- **`look_asked_at` survives a new round, `identity_looked_at` does not.** `request.test.ts`: "keeps and clears every column of the table as settled" and "keeps when the customer asked for a look, and forgets when the old Page was looked at".
- **Attack cases.** `ads-daily-look.test.ts`: `erp_client` is refused (42501) at every column of `platform.ads_invoice_lines`, by name, and the test fails for a column it does not list. `ads-managed-tables.test.ts`: "the newer columns: a tenant reads them in its own rows only".
- **`pnpm check:licences` and `pnpm check:imports`:** ok (902 packages; 5,936 files). A scratch source file of `packages/server` that imported `@erp/ads` passed with the new entry in the rule and was refused as `not-allowed:server->ads` without it; the file is gone.
- **A type test refuses `amazon` and a misspelt platform.** `packages/db/src/ads-platform.type-cases.ts`, checked by `pnpm typecheck`. Planted fault: with one function (`ads_look_note`) back to `string`, typecheck failed with two "Unused '@ts-expect-error' directive"; put back.
- **The plan's commands:** `needs tadh tadk`, `apart`, `contract`, `scope TADMS05d`: ok. `tests` of `request.test.ts` and `ads-daily-look.test.ts`: ok; with `accepted_note` together with `free-half.test.ts` and the export and delete tests (11 files, 238 tests); before it in a wider run with all of `managed/`, the restore tests and `ads-task-rules.test.ts` (43 files, 939 tests). `pnpm db:migrate --target test`: exit 0. `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 3,912 cases, 134 of 134 tenant tables.
- **`pnpm test packages/db`:** exit 0, 172 files, 4,373 tests, with nothing else of this lane beside it. Two of the four runs of the folder were red, each by one test at its limit of 5 s that this step does not touch, while another run of this lane went beside it (see the line for FINDINGS).
- **`autobuild/steps/phases.sh`:** typecheck, lint and check exit 0.

## rebuild.sh

It ran three times in this lane and did what it says; it did not have to be mended. Before it, `db:migrate` refused the changed 4123 file. It took 13 s, and all ten databases of `tools/db/lib.mjs` had a new oid afterwards. It migrates `erp_test` and `erp_dev` only; the `multi` and `moved` databases stay empty until the next vitest run migrates them.

## What the checks say, for the reviewer

- `ads_deposits_net_found`, `ads_deposits_net_range`: `net_minor` stands only beside `moved_minor` and `transaction_id`, has the sign of `delta_minor`, is never 0 and never further from 0 than `moved_minor`. The reverse is allowed: an entry's amount without `net_minor`.
- `ads_balances_readings_check` (an array, at most 4 KiB) and `ads_balances_readings_known`: each entry has `day`, `askedAt` and a whole `balanceMinor` in their form. More members pass; a day that is no real date passes too.
- `ads_account_requests_identity_absent` now names `identity_looked_at`; `ads_account_requests_looks_finite` refuses an endless instant in either column.
- `ads_invoice_lines_compared_check` keeps its name and now covers `counted_minor`, `unexplained_minor` and `why`. New: `_surcharge_check`, `_why_check`, `_accepted_check` (who and when both or none; a note only with them), `_accepted_note_length` (1 to 500 characters), `_version_check`.
- `ok` true together with a code in `why` is **not** refused: the briefs do not say whether `not_booked` alone makes a line wrong.

Rule 14: nothing searched and no package added; these are our own tables. Used what is there: the pattern of `email.type-cases.ts` for the type test, and the workspace package `@erp/ads`.

Deviations:

- **One check the brief does not name in so many words:** `ads_deposits_outside_dated`, an `outside` row has a `sent_at`. The brief settles what the column means there, and a row without it would silently be left out of a dated reading. The test constant `OUTSIDE` in `ads-managed-tables.test.ts` got a `sent_at` for it; it is the only older row form that is no longer accepted.
- The types of two answers changed with the arguments: `AdsTask.platform` and `AdsClosedAccount.platform` are `ManagedAdsPlatform` too.
- `pnpm-lock.yaml`: the three lines were written by hand, because a lane has no network and `pnpm install --offline` could not resolve another package's metadata. `pnpm install --offline --frozen-lockfile` accepts the file and links the package.
- `packages/server/test/isolation-inputs/platform-api.ts` needed no change: no function changed its arguments in the database.
- The test that imports `CAPABILITIES` stands in `request.test.ts`; TADMS06b moves it.
- `ads_invoice_lines.accepted_note` is not in the brief; the coordinator decided it before the review. No type of `packages/db/src/contract.ts` names a row of this table, so none changed there. The isolation world puts its sentinel into the note, so K1 looks for it in what a client gets.
- During the wide test run of 43 files the kernel killed one process of this machine for lack of memory. Which one is not known; both runs of this lane at that moment ended with exit 0.

Also changed: packages/db/src/ads-platform.type-cases.ts (new: the type test; `packages/db` type-checks only `src`, so a case in `test/` would prove nothing)

Provides: `ManagedAdsPlatform` of `@erp/db` ('google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin'), taken by every function of 4121 to 4126 that takes a platform.

- `RequestRow.lookAskedAt: string | null` and `RequestRow.identityLookedAt: string | null`; `noIdentity(now)` clears the second. Neither is in `RequestSet`.
- `tenant.ads_deposits.net_minor`: write it in the same statement as `moved_minor` and `transaction_id`. An `outside` row needs `sent_at`.
- `tenant.ads_balances.readings`: `{ day: 'YYYY-MM-DD', askedAt: '…Z', balanceMinor: whole number }[]`; 21 of the longest entries fit.
- `platform.ads_invoice_lines`: `counted_minor`, `surcharge_minor`, `unexplained_minor`, `why`, `accepted_by`, `accepted_at`, `accepted_note`, `version`. `why` holds at most 20 codes of the form `[a-z][a-z0-9_]{0,39}`.
- `@erp/ads` may be imported by `packages/server`. The rule also lets `@erp/ads/simulate` through, which the package's own comment keeps for tests.

For later steps:

- TADMS25b refuses a fee above the invoiced amount (`surcharge_minor` above `invoiced_minor`) before the write; the table refuses it too, but with an error of the database.
- `ads_invoice_lines.accepted_note` is the place of the note `acceptTax` takes: 1 to 500 characters or null, only with `accepted_by` and `accepted_at`. It never goes into an audit row, an event, a task or a log, and never leaves the staff side.

Skipped: none.

Lines for docs/DECISIONS.md:
- TADMS05d: `ads_deposits.net_minor` stands only with `moved_minor` and `transaction_id`, because the match writes the three together; an `outside` deposit must have `sent_at`, the time of its entry.
- TADMS05d: the entries of `ads_balances.readings` are checked for their three members and forms, since a write-off follows from them; further members are let through, because no later step may change the migration.
- TADMS05d: `ads_invoice_lines.why` is checked for the form of its codes and not against the list, as `reason` of a request is; `counted_minor` and `unexplained_minor` may be below 0, a named fee may not be above what was invoiced.
- TADMS05d (coordinator): `ads_invoice_lines.accepted_note` holds the note of staff who accept a line's tax rate, because free text of staff never goes into an audit row (contract section 4); it may be missing, and stands only where somebody accepted the line.
- TADMS05d: `ManagedAdsPlatform` is written out in `packages/db/src/contract.ts` and not derived from `AdsPlatformKey`, so that a platform added there does not become a managed one unseen.

Lines for autobuild/FINDINGS.md:
- TADMS05d (tests outside the track): two tests passed their limit of 5 s in `pnpm test packages/db`, once each, while another run of the same lane went beside it: `packages/db/test/migrate/migrate.test.ts`, "builds an index concurrently while a second runner waits, and both end without an error" (5,044 ms), and `packages/db/test/migrate/online.test.ts`, "loads the step files of packages/db/online in order" (5,184 ms). Each file passes alone (17 of 17, 10 of 10). The folder was run four times: two runs red by these, two green, the last with 4,373 of 4,373.

TADM-F34 joins with this step (added by the orchestrator at the join): the repair of `packages/ads-wire-tiktok/src/account-of.ts`, its two test files and the two tests of `packages/server/test/advertising/transport/managed.test.ts`, built and reviewed on the stronger model with TADMS07c, applied here unchanged (`autobuild/handoff/TADM/F34-wire.patch`).

Verify: exit 0 in 2975 s (2552 test files, 111941 tests)
