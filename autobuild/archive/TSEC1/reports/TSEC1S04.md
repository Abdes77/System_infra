STATUS: DONE

I started from the previous attempt: `git apply autobuild/failed/TSEC1S04.patch` applied cleanly. Then I checked the work against the brief, one requirement at a time:
- Both `0090` files hold only `create or replace function` statements and the `grant execute` lines repeated by name.
- Every path is `pg_catalog, platform, pg_temp` (23 platform functions) or `pg_catalog, pg_temp` (the 2 tenant functions).
- A grep of both files finds no bare type in arguments, results, declarations or casts. The one exception is the data word `'boolean'` in `jsonb_typeof(…) <> 'boolean'`, which the brief says stays.
- The policy text of `protect` casts to `pg_catalog.uuid`.
- Nothing needed repair, so no file the patch brought was changed afterwards. That means no `0090` change, no new `contract:record` run and no new DECISIONS line.

`docs/DECISIONS.md` already ends with the heading `## Final build, track TSEC1`, the attempt's decision line, the rescue line (exactly once, checked with `grep -c` → 1) and the two `- CONTRACT` lines.

## Done when

- `pnpm verify` and `pnpm db:migrate` (also `--target test`, `--target split`) exit 0.
  - Gate check 1 exit 0, last line `migrate: ok, 0 file(s) applied`. Both `0090` files were already applied locally.
  - `pnpm verify` (run in the background): `Test Files 358 passed | 7 skipped (365)`, `Tests 10502 passed | 13 skipped (10515)`, `verify: ok`, exit 0.
  - Gate check 2 (every in-scope function in all five databases ends its path with `pg_temp`, and `erp_test` has at least 22 definer functions): exit 0.
- Check 3 passes. It builds an old database without the `009x` files and a fresh one from all files, and compares both with `erp_test`. Output: `same bodies, signatures, owners and grants: 0 differences`, exit 0.
- `pnpm test:contract packages/db/test/contract packages/db/test/tenant/base-tables.test.ts packages/db/test/security packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts` (check 4): `Tests 358 passed (358)`, exit 0.
  - Check 5 (the case alone, with its control): exit 0.
  - Check 6 (`pnpm test:split …`): `Tests 225 passed (225)`, exit 0.
- Check 7 (corrected): on a copy of `erp_test` with the whole old `platform_api.usage_add` of `0003` put back, the case fails and names `platform_api.usage_add` and `erp_migrator`, and the control passes. Exit 0.
- Check 8: the catalog test names each of the thirteen planted breaches. It passes with no plant and with a correct definer function planted. Exit 0.
- `docs/DECISIONS.md` ends with the two `- CONTRACT` lines:
  - Checks 10 and 11 (one line per frozen file, with clause §3 and `review: autobuild/reports/TSEC1S04.review.md`): each exit 0.
  - Check 9 (contract wording) and check 12 (both `0090` files non-empty, no `drop|alter|revoke`): each exit 0.
  - `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`.
- `K4_STEP=TSEC1S04 pnpm kpi:k4 --gate` (check 13, run in the background): `K4: 0 failed of 6244 requests … jobs: 1873 events counted, 0 lost, 0 run twice; target met`, exit 0.
- `git status --short` shows:
  - the two `0090` files, `docs/contracts/tenancy.md`, `packages/db/test/contract/platform-api.test.ts`, `packages/db/test/tenant/base-tables.test.ts` and `tools/contract-frozen.json` (all owned);
  - `autobuild/kpi.json` and `docs/KPI_LOG.md`;
  - `autobuild/state.json` and the deleted old `autobuild/reports/TSEC1S04.md`, both from the orchestrator before this attempt started;
  - this report.

Deviations:
- The `grant execute` lines keep the type spellings of the creating files (`int`, `boolean`, `uuid`). They are resolved once, at migration time, as `erp_migrator`, and never inside a function. This was recorded in `docs/DECISIONS.md` by the first attempt.
- Each re-created function has a short `--` comment naming its creating file. Check 3 strips comments.
- Rule 14: no outside code was needed and none was searched for. The bodies are the repository's own migrations, laid out as in T14R's `1401`. No package was added and nothing was copied.

Skipped: none.

For the chain session:
- On this branch, no function created by a file numbered above `0099` is in scope. The six `pgboss` functions set no path and are not definer.
- T14R's `1400`/`1401` (`fx_rates_put`, `fx_rates_on`) still use `pg_catalog, platform`. When T14R merges, the catalog test will flag them. They need one more file in part 14's block with `pg_temp` last (QSEC1.6).
- Other weaknesses seen beside this one: none.
