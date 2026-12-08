# Plan review of track T14R

The plan was reviewed by three read-only critics (completeness and architecture, step design,
model/effort/cost). Round 1 findings, and what was done with each. `node autobuild/ab.mjs validate`:
0 errors after the changes.

## Round 1

| # | Finding | Result |
| --- | --- | --- |
| A | Rerun safety on the persistent `erp_test` | Applied. T14RS01, T14RS03, T14RS04 and T14RS05 carry one table of codes and day bands per test file (`QA?` 40–70 days back, `QB?` 75–100, `QC?` 2001, `QD?` 105–118, the fixture's 30 codes on its five weekdays). Each file deletes as the migrator its own codes and every row in its band before and after. `fx_rates_on` assertions ask a day in the file's own band and expect a day stored in the same run (the empty case asks `1999-12-31`). The checks run `fx-rates.test.ts`, `part-14.test.ts`, `tools/fx` and `fx-path.test.ts` twice in a row. |
| B | 120-day boundary on weekends | Applied (rewording): "oldest weekday ≤120 days back accepted, newest weekday ≥121 back refused"; tests read today from the database in UTC; "future" is a weekday at least 3 days ahead. |
| C | 5,000-item case in T14RS05 | Applied (spy): with one put per day (G) a call can never exceed 5,000, so T14RS05 proves with a spy on `fx_rates_put` that each call carries one day, at most 5,000 items, oldest first. No wider code range needed. |
| D | Default source fail-safe | Applied. `fixture` only when `APP_ENV` (trimmed, lower case) is `development` or `test`, as `LOCAL_ENVS`/`isLocal` in `stripe.ts`; `ecb` otherwise. Tests cover unset, staging, production, development, test. A DECISIONS line is required. The loader refuses `fixture` without `--target` (exit 1, before connecting), with a test and a gate check. T14RS07's runbook uses `FX_SOURCE=ecb pnpm fx:load ...`. |
| E | Near-midnight flake in T14RS05 | Applied: fixture adapter built once from a frozen `t0`; second run with fresh process memory and an empty in-memory cursor, or only the job's clock moved. |
| F | Adapter timeouts in the seam | Applied: `timeoutMs` (default 10_000) and `maxBytes` (default 20 MB) in `FxAdapterOptions`, defaults exported; tests use small values plus one assertion of the defaults. |
| G | Batching, per-tenant cost, invalid `FX_SOURCE` | Applied. One `fx_rates_put` per day, oldest first, never split; a refused day is logged `fx.fetch_failed` with its day and later days are still stored. The hour the cursor showed is remembered in process memory and the rest of that hour costs no database call (test: 100 runs, at most 1 cursor read). An invalid `FX_SOURCE` is caught in the job and logged at most once per hour per process (test). T14RS07 has the runbook line. |
| H | K1 case 2 control | Applied: the wrapped platform records every `fx_rates_put` and `job_cursor_set` call; the control is a put with fixture items (or `fx.fetch` with `days` ≥ 1); the leak check covers the arguments of every recorded call and the stored rows. |
| I | Shared fakes | Applied: T14RS03 writes `packages/server/test/money/fakes.ts`; T14RS05 imports it and protects it (T14RS06 too). |
| J | T14RS05 protect and K4 | Applied: protect adds `part-14.test.ts`, `isolation-inputs/money.ts`, `fx.live.test.ts`, `fakes.ts`. Check `K4_STEP=T14RS05 pnpm kpi:k4 --gate` (900 s) added; `K4_STEP` is the variable `tools/kpi/k4.mjs` reads. |
| K | T14RS05 review on fable; reviewer sections | Applied: T14RS05 review is `{ fable, high }`. T14RS01 and T14RS05 each have a "For the reviewer" section covering design section 5 item 1: search_path and schema-qualified tables, no update/delete, every refusal and dodge, all-or-nothing, no grant including `erp_admin`, `EXECUTE` by name, extras and registry. |
| L | T14RS01 hardening | Applied, all of it. Every table schema-qualified and aliased, with `search_path = pg_catalog, platform` kept: the gate checks that exact value, and qualification closes the temp-table path. `[0-9]` in SQL regexes; null provider, batch and day refused. Tests for temp-table shadowing and nulls. DECISIONS line for the UTC date. Privilege proof as test assertions: `aclexplode(relacl)`, `prosecdef`, owner, `proconfig`, `public`, exact `erp_%` grantees. The gate's `psql` check is kept as well. |
| M | Loader repair of a holiday row | Applied: `--replace <day> --allow-empty` deletes a day the feed lacks (test, gate grep); the loader imports `../../packages/server/src/adapters/fx.ts` directly; T14RS05 adds the holiday row to the threat model's residual risk; T14RS07 the runbook line. |
| N | One fetch call, same-origin redirects | Applied: one small function holds the only `fetch` call; redirects only to the same origin (scheme, host, port), no user info, relative `Location` resolved, at most five hops; tests for each. **Note for the closing step:** if track T08A (egress-only check, `tools/checks/egress-allow.json`) merges into `main` first, add `packages/server/src/adapters/fx.ts` with its reason after merging main (CHAIN.md rule 10). |
| O | Fixture currency list | Applied: described as a fixed test set of 30 codes, not the ECB's current list (BGN probably left it in 2026). The vendor check reports the current count; the live test stays "at least 20". |
| P | Reviews and timeout | Applied. T14RS04 review is opus/high; T14RS07 review is opus/medium; T14RS06 gets review opus/medium rather than a readings-only diff check, because its brief allows honest test repairs. T14RS06 check 2 timeout is 3600 s. |
| Q | Session rule for Fable | Recorded below. |

## Session rule (Fable)

Any build, retry, rescue or review that `ab.mjs` issues on `fable` is started on `opus` at `high`
instead. The planned Fable reviews are those of T14RS01 and T14RS05. While Fable is at its usage
limit (now, until 16:00 UTC), they also run on `opus` at `high`, each with a line in
`autobuild/FABLE_OWED.md` (step id, what Fable was to do, the step's commits). After the reset,
before the track closes, each owed review is done on `fable` at `high` as a second look
(`autobuild/CHAIN.md`, "When Fable is at its usage limit").

## Validator warnings, answered

- "the last step should be kind accept": the documents follow the acceptance run by
  `autobuild/CHAIN.md`, step 3 ("the acceptance run of the track, then the refresh of the
  documents"), so T14RS07 is kind `docs` after T14RS06 (`accept`). T14RS07 runs no measurement,
  and its checks prove it removed no line and touched no code.
- "brief is over 140 lines" for T14RS01 (149) and T14RS03 (144): the extra lines are the shared
  table of codes and day bands (A) and, in T14RS01, the reviewer section (K), which the review asked
  for in each brief. Each step is still one unit: a migration, its functions and their tests, or one
  job and its tests. Splitting would separate a function from the refusals that define it.
