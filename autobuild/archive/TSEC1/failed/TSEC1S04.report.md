STATUS: BLOCKED

Everything in the step is built and every "Done when" item holds except one: gate check 7. That check
can't pass if the step is built correctly. It reverts only the search path of `usage_add`, and expects
the attack case to fail. But the same step (QSEC1.2, rule 2) also schema-qualifies every type in the
body, and that alone closes the hole. Nothing in the function is still looked up in `pg_temp`, so the
case correctly passes on that copy. Shown below with a control experiment. The brief also requires
the catalog test (check 8) to pass, and no body satisfies both check 7 and check 8.

## What was built

- `packages/db/migrations/platform/0090_functions_search_path_pg_temp.sql`. It re-creates the 23
  platform functions listed from the catalog: 21 in `platform_api` (from `0003`, `0005`, `0007`),
  plus `platform.signup_insert` and `platform.template_versions_guard`. Each now has
  `set search_path = pg_catalog, platform, pg_temp`. Every type in its arguments, results, `returns table` columns, declarations and
  casts is qualified (`pg_catalog.int4/int8/bool/...`, `platform.signups`). `interval '…'` became
  `'…'::pg_catalog.interval`, `\d` became `[[:digit:]]` and `\.` became `[.]`. The data word `'boolean'` in `usage_add`
  stays. Argument names, order and defaults are unchanged, and so are the `returns table` column
  names and `#variable_conflict`. The `grant execute` lines of the creating files are repeated by name.
  There is no drop, alter or revoke.
- `packages/db/migrations/tenant/0090_functions_search_path_pg_temp.sql`: `tenant_fn.protect`
  (`pg_catalog, pg_temp`; its dynamic policy text now casts to `pg_catalog.uuid`) and
  `tenant_fn.purge_tenant` (types qualified), with its grant repeated.
- `docs/contracts/tenancy.md`: in §3, the sentence is replaced with the brief's wording plus the one
  new sentence. In §9, a new row for `withTempObjects(role, target, fn)` (TSEC1S01), describing what
  the helper does as its comment in `packages/db/src/testing.ts` says.
- `packages/db/test/contract/platform-api.test.ts`: the constant is now
  `'search_path=pg_catalog,platform,pg_temp'`. `packages/db/test/tenant/base-tables.test.ts`: the
  expected config of `protect` is now `'search_path=pg_catalog, pg_temp'`.
- `pnpm contract:record` rebuilt `tools/contract-frozen.json`. `docs/DECISIONS.md` ends with a new
  heading `## Final build, track TSEC1`, one TSEC1S04 decision line, and the two `- CONTRACT` lines.

## Done when

- `pnpm db:migrate`, `--target test` and `--target split` exit 0. The first run applied
  `platform/0090…` and `tenant/0090…` to every database. Gate check 2 (every in-scope function in all
  five databases ends with `pg_temp`, and `erp_test` has at least 22 definer functions) exits 0.
- `pnpm verify`: `Test Files 358 passed | 7 skipped (365)`, `Tests 10502 passed | 13 skipped`, then
  `verify: ok`, exit 0. Run in the background.
- Check 3 (old database without `009x`, fresh database in name order, compared with `erp_test`):
  `same bodies, signatures, owners and grants: 0 differences`, exit 0.
- `pnpm test:contract packages/db/test/contract packages/db/test/tenant/base-tables.test.ts packages/db/test/security packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts`:
  `Test Files 14 passed (14)`, `Tests 358 passed (358)`.
- Check 5 (the case alone, JSON reporter): exit 0. The case passed and the control `calls every
  definer function each role may execute` passed.
- Check 6 (`pnpm test:split …`): `Test Files 7 passed (7)`, `Tests 225 passed (225)`, exit 0.
- **Check 7: FAILS. This is why the status is BLOCKED.** Output: `the case must have failed; it passed`,
  `the failure does not name platform_api.usage_add`, `the failure does not name erp_migrator`.
  Control experiment: I ran the same harness on a scratch copy of `erp_test` (same `K1_FAULT=policy`,
  same `revoke temporary`) twice:
  - With the **whole** old `usage_add` re-created from `0003` (old path and unqualified types):
    `case failed`, `platform_api.usage_add ran the caller's type as erp_migrator (database
    erp_tsec1_scratch): called by erp_admin, form (a); erp_admin, form (b); erp_client, form (a);
    erp_client, form (b)`.
  - With **only** the old path, as check 7 does: `case passed`.

  So the harness and the case are sound. PostgreSQL searches `pg_temp` only for unqualified relation
  and type names. The new `usage_add` has none, so putting the old path back reopens nothing. Making
  check 7 pass would mean leaving a type unqualified in `usage_add`. That breaks rule 2, makes the
  catalog test and check 8 fail, and leaves the hole half open. I did not do that.
- Check 8 (the catalog test names each of the thirteen planted breaches, and passes without them,
  with a correct definer planted): exit 0.
- Checks 9 to 12 (contract wording, the two `- CONTRACT` lines with
  `review: autobuild/reports/TSEC1S04.review.md`, and the `0090` files with no
  `drop|alter|revoke`): each exits 0. `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files
  match the manifest`.
- `K4_STEP=TSEC1S04 pnpm kpi:k4 --gate` (background): `0 failed of 5520 requests … jobs: 1657
  events counted, 0 lost, 0 run twice; target met`, exit 0.
- `git status --short` shows only: the two `0090` files, `docs/contracts/tenancy.md`,
  `packages/db/test/contract/platform-api.test.ts`, `packages/db/test/tenant/base-tables.test.ts`,
  `tools/contract-frozen.json`, `docs/DECISIONS.md`, `autobuild/kpi.json`, `docs/KPI_LOG.md`, and
  `autobuild/state.json` (already modified by the orchestrator before this step started).

## What would unblock

Change gate check 7 of TSEC1S04 (`steps[3].checks[6]`), and check 5 of TSEC1S08, which has the same
premise. Instead of
`alter function platform_api.usage_add(jsonb) set search_path = pg_catalog, platform`, re-create the
whole old function in the scratch copy. That is the `create function platform_api.usage_add …
$fn$;` statement of `packages/db/migrations/platform/0003_platform_api.sql`, run as
`create or replace`. The case then fails and names `platform_api.usage_add` and `erp_migrator`, as
the second experiment above shows. Alternatively, keep the old path and also put back one bare type
(for example `v_day date;`). The plan files belong to the orchestrator, so I did not change them.
With that correction, no change to this step's code is needed.

Deviations:
- The `grant execute` lines keep the type spellings of the creating files (`int`, `boolean`). They
  are resolved once at migration time as `erp_migrator`, never inside a function. This is recorded in
  `docs/DECISIONS.md`.
- Each re-created function has a short `--` comment naming its source file. Check 3 strips `--`
  comments, so this does not affect the body comparison.
- Rule 14: no outside code was needed. The bodies come from the repository's own migrations, laid
  out as in T14R's `1401_money_fx_rates_qualified_types.sql`. No package was added and nothing was
  copied from outside.

Skipped: none.

For the chain session:
- No function created by a file numbered above `0099` exists on this branch (`1100`, `1101`, `1105`,
  `0111`, `020x` create none in scope; the six `pgboss` functions set no path and are not definer).
  T14R's `1400`/`1401` (`fx_rates_put`, `fx_rates_on`) still use `pg_catalog, platform`. When T14R
  merges, the catalog test will flag them, and they need one more file in part 14's block with
  `pg_temp` last (QSEC1.6).
- Weaknesses seen beside this one: none beyond the above.
