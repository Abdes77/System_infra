STATUS: DONE

# TADMS03 · Tenant tables

Verify: exit 0 in 1391 s (1553 test files, 59441 tests)

That is the third full run. The first two were red in tests this step does not touch; see "The two red runs".

## Done when

- **Both `db:migrate` commands twice without a change.** On rebuilt databases `pnpm db:migrate` and `pnpm db:migrate --target
  test` applied every file; run twice more, each answered `migrate: ok, 0 file(s) applied`.
- **`packages/db/test/ads-managed-tables.test.ts`**: 20 tests pass.
  - One bad row or more per check, refused by the check it names. A test compares the list with the catalog, so no check is
    without a bad row. Rows the rules can hold are accepted.
  - Without `identity_id`: each column of the Page alone is refused, state and proof too (`identity_signed_from` and
    `identity_signed_at` as a pair, because alone their own check refuses them); `identity_changed_at` alone stands.
  - Every column of contract section 6, point 10 and the six of Q41.1234 exist with their types.
  - Two open deposits of one account are refused in all nine pairs of open states, by insert, by reopening an ended row, and from
    two connections at once (the second is seen waiting for the first; then five at once give one row).
  - A second row with one transaction id for one account is refused, for another account taken.
  - Protection forced, no foreign key in either direction, the indexes as written; tenant B neither sees, changes nor writes a row
    of A; neither app role may delete a deposit.
- **`pnpm test packages/db`**: 108 files, 2992 tests passed. **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (2526 cases, 0 failed;
  tenant tables covered 100 of 100 ...)`.
- **`tadm-checks.mjs`** `free`, `contract`, `scope TADMS03`: ok; `tests` on the two files: 28 passed, ok.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 (61 s, 4 s, 84 s). Typecheck does not cover
  `packages/db/test`; `tsc --noEmit --strict` on the new test file alone: no error.
- Besides: the two test files and `packages/db/test/tenant` with `ERP_TEST_ENV=split`: 150 tests passed.

## The two red runs

- Run 1 (exit 1 after 1964 s): `packages/server/test/request-path/request-path.test.ts`, "a locked tenant answers 402 ...", over
  its 5 s limit. The file passed alone right after, but **the case alone also failed in 4 of the next 8 runs**, partly while
  another agent's scripts used the processors. Four runs each with and without this step's two source files: 3.7 to 4.2 s without,
  3.4 to 4.3 s with. So this step does not cause it, but the case is close to its limit and can turn red again. TADM-F1.
- Run 2 (exit 1 after 1669 s): `tools/db/global-setup.test.ts` and `packages/server/test/isolation/reports.test.ts`; both pass
  alone. The first: most likely a test run in a second worktree without 4120 dropped this checkout's scratch template (read in the
  code, not seen in a log). The second: a test that books the first free slot ran across 02:30:00. TADM-F2, TADM-F3.
- **For the orchestrator:** while a step with a migration is open, let no test run in a second worktree beside its full run.
- No test, limit or timeout was changed for any of this.

Rule 14: nothing generic to look for (tenant tables and their checks). Used what exists: `tenant_fn.protect`, `TENANT_TABLES`, the
row factories, `insertSql` and `inTenant` of the contract tests.

Deviations:
- Checks beyond the brief's list, each from the spec's words, with lines in `docs/DECISIONS.md`. **A later builder's test rows must
  satisfy them:**
  - deposits: `unknown` needs `request_id`, `sent_at` and `balance_minor` like `sending`; `outside` is only `done` or `failed`;
    `is_transfer` false only on `outside`; `top_up` above 0, `lower`, `idle`, `stopped`, `leaving`, `staff` below 0;
  - requests: `made` and `open` need `external_id`; a `reason` needs `reason_since`;
  - balances: `balance_minor` and `balance_read_at` together; `base_minor` needs `base_month`; `back_asked_minor` above 0 and with
    `back_asked_at`; `min_in_minor` and `max_back_minor` not below 0;
  - advertisers: the values of `sources` are the five sources; a text is null or has at least one character.
- `ads_balances` has no currency column, because Q41.1201 names none; it stands on the account and on each deposit.
- Size: about 1,290 lines instead of 770 (migration 319, its Drizzle description 312, tests 595). There is no clean cut: a table is
  not finished without its description, factory and restore kind.
- The migration was corrected once after it had been applied locally (`sources` let a list pass), so the five local databases were
  dropped and rebuilt as contract section 5 says, with `tools/seed/platform.test.ts` run once.

Also changed: `autobuild/FINDINGS.md` (TADM-F1 to TADM-F3, contract section 1) and `docs/DECISIONS.md` (five lines at its end).
`autobuild/kpi.json` was written by the K1 measurement.

Provides: four tables, two unique indexes to catch by name, their Drizzle descriptions and row factories.
- Tables `tenant.ads_advertisers` (tenant_id), `tenant.ads_account_requests` (tenant_id, platform), `tenant.ads_balances`
  (tenant_id, account_id), `tenant.ads_deposits` (tenant_id, id); the comment of a column says who sets it and by which clock.
- Unique indexes to catch by name: `ads_deposits_open_key` (a second open deposit), `ads_deposits_transaction_key` (an entry that is
  stored already). The driver's error has the name in `constraint_name`, the code is `23505`.
- Drizzle, `packages/db/src/schema/tenant.ts`: `adsAdvertisers`, `adsAccountRequests`, `adsBalances`, `adsDeposits` (amounts in mode
  `number`; raw SQL answers a `bigint` as the driver gives it).
- Row factories of the same four names in `packages/db/test/tenant-rows.ts`: a request `google`, `ready`; a deposit `top_up`,
  `ready`, 5000 EUR.
- `erp_client` and `erp_admin` have no delete on `ads_deposits`.

Skipped: none
