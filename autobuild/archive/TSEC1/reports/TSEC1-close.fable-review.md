# TSEC1 close: independent review of the merge repair

Reviewed: commit `432562f` (migration `1402`, the two test files, two document lines) and the
documents of `252a013`, against `packages/db/migrations/platform/1401_money_fx_rates_qualified_types.sql`.
The reviewer did not see the work (docs/REQUIREMENTS.md section 12). Fix commit: `640f9a8a`.

## Verdict

The repair is correct. Migration `1402` is right as written and needed no change. Two test
weaknesses were found and fixed; no production code changed in the review.

## Problems found

### 1. The attack case did not reach the bodies of the two functions (medium; fixed)

`packages/server/test/isolation/definer-temp-types.test.ts` calls each function with the
registry's arguments. For `platform_api.fx_rates_put` and `fx_rates_on` the registry
(`packages/server/test/isolation-inputs/platform-api.ts`) gives a tenant id as the provider,
which both refuse on their first line (`INVALID_BATCH`, `UNKNOWN_PROVIDER`). So every call,
including the five new `date` values, ended before any cast, any query or `p_day` was read: the
`date` entries were correct (cast `pg_catalog.date`, catalog name `date`, values null, both
infinities and both ends of the range) but proved nothing about the only function that has a
`date` argument.

Proof, on the local test database, undone afterwards: both functions were re-created with the
path `pg_catalog, platform` and one bare cast behind the provider check
(`(v_item ->> 'day')::date` in `fx_rates_put`, `p_day::date` in `fx_rates_on`). The attack case
stayed green (68 tests: 5 failed, all in the catalog test and `fx-rates.test.ts`). With the whole
of `1400` restored instead, the case did fail, but only through the declarations.

Fix: `rateCalls` adds calls of both functions as `ecb` to every visit that may execute them,
in the same rolled-back sessions and in one fixed order: a rate of twelve decimals is stored,
read on its day, on the next day and on every malformed date, then `fx_rates_put` gets a day
that is no date, a rate of 0, a jump over 50 %, the next day within 50 % and the stored day
again. Each call carries its expected outcome (`success` or `INVALID_BATCH`), checked in the
baseline; the shadow sessions are compared with the baseline as before. The second case of the
file requires that the client and the admin stored and read a rate in the baseline and in both
forms. The registry is unchanged, no case was added (K1 still counts 535), nothing is stored
(code `QKA`, weekdays 27 to 32 days back, used by no other test).

Proof of the fix: with the same narrow change applied again, the case fails and names
`platform_api.fx_rates_put` as running the caller's type as `erp_migrator` in both forms for
both roles, and every `fx_rates_on` call as `ecb` as changed against the baseline. The database
was then restored by running `1402` again (path and bodies read back from the catalog).

### 2. Precision in the two rolled-back cases of `fx-rates.test.ts` (low; strengthened)

The old cases read the stored row as the migrator after the commit (`4.200000000000`,
`4.250000000000`). In a `withTempObjects` session nothing is committed and the client cannot
read the table, so the row is read through `fx_rates_on`, which answers `trim_scale(rate)`:
`4.2`, `4.25`. Decision: no value precision was lost (a value of `numeric(24,12)` and its
`trim_scale` text name each other exactly), and the scale of the column is still pinned by the
committed cases of the same file (`7.500000000000`, `1.087600000000`, `150.000000000000`,
`1.500000000000`). What was lost is the reader that does not go through the function under
attack, and a short rate does not show a lost digit. Each case now also stores a rate that uses
every digit of the column and reads it back digit for digit: `123456789012.123456789012` beside
the caller's temporary table `fx_rates`, `0.000000000001` under the caller's temporary types.
No assertion was removed; `stored` (empty after the rollback) covers the new codes too.

## Checked and found right

- `1402` against `1401`: `diff` shows the header comment and the two `set search_path` lines
  only (`pg_catalog, platform, pg_temp`). Same names, argument and result types, bodies, owner
  (`create or replace`), and the same two `grant execute` lines to `erp_client, erp_admin`.
  Additive: a new file, `create or replace` only. Every type in arguments, results,
  declarations and casts is `pg_catalog.…`; tables are `platform.…`; no backslash.
- The number `1402`: it must run after `1401` on a new database, so it cannot be in the track's
  own block; no file `14xx` beside `1400` and `1401` exists on `origin/main` or
  `origin/claude/final-build-t14r`. Recorded in `docs/DECISIONS.md`.
- The catalog test `packages/db/test/security/definer-functions.test.ts` passes, and names both
  functions (rules 1, 2a, 2c, 2e) when `1400` or the narrow change is in place.
- `fx-rates.test.ts`: the pinned configuration is the new path; `attempt` reports the same
  messages the old `message(c.query(...))` did; the spy log, `added`, `again`, both refusals
  and the read on the next day are asserted as before; the `standard_conforming_strings` case
  still commits and reads the stored row.
- `252a013`: the K1 and K4 readings, the build report paragraph and the KPI log line match what
  was measured here (K1 535 cases).
- Nothing was copied from elsewhere; no frozen contract file changed in `432562f`, `252a013`
  or in this review.

## Commands run after the fixes

| Command | Result |
| --- | --- |
| `pnpm db:migrate` | ok, 0 files applied |
| `pnpm vitest run packages/db/test/security packages/server/test/isolation/definer-temp-types.test.ts packages/db/test/platform/fx-rates.test.ts` | 7 files, 149 passed |
| `pnpm test:split` on the same paths | 7 files, 164 passed |
| `pnpm test:contract packages/server/test/isolation/definer-temp-types.test.ts` | 6 passed |
| `pnpm kpi:k1 --gate` | 0 leaks, 535 cases, 0 failed; `autobuild/kpi.json` unchanged |
| `pnpm verify` | exit 0, 17913 passed, 19 skipped |

## Changed in the review

- `packages/server/test/isolation/definer-temp-types.test.ts`
- `packages/db/test/platform/fx-rates.test.ts`
- `docs/ARCHITECTURE.md` (three lines in the TSEC1 guards), `docs/DECISIONS.md` (one line at the end)

## Left to the chain session

- `origin/main` moved to `41a52e0c` (track T04) after this branch merged it. It was not merged
  or reviewed here; after the next merge the catalog test and the attack case name any new
  function that breaks the rules or has no inputs.
- The fix commit carries the trailer `Co-Authored-By: Claude Fable 5.2`, the model that did this
  review, not the `Claude Opus 5.5` line the task text gave.
