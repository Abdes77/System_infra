# Independent review: third merge of `main` into `claude/final-build-t01a`

Reviewed: merge commit `a38f4b1` (parents `b8ab994` T01A, `41720b0` main = PR #24, track TSEC1;
merge base `41a52e0`) and the repair commits `ab024b2` (migration `0126`, test changes) and
`baecb52` (K1, K2). The reviewer did not make the merge and did not see the work. Date:
2026-12-09. Model of the review: Opus 5.5 (`claude-opus-5-5`), in place of Fable
(`autobuild/archive/T01A/FABLE_OWED.md`).

## Verdict

No defect in product code. Migration `0126_launch_definer_types` is additive, its 26 functions
have T01A's latest bodies with only the type names spelled with their schema, every search path
ends in `pg_temp`, and the three orders a database can see (fresh; T01A's files before TSEC1's
`0090`; `main` first, T01A's files later) end in the same schema, byte for byte. Without `0126`
the second order reopens F-02 and loses the look-alike rule of `0125` (shown below). The frozen
files keep the stricter text of each side. Two test edits of the repair narrowed what a case
covers; both are put back stricter (findings 1 and 2). Nothing else is changed.

## Findings

1. **Repaired: the F-17 attack case no longer ran `branding_set` to its end.**
   `packages/server/test/isolation-inputs/definer-functions.ts` (repair `ab024b2`) gave
   `platform_api.branding_set` a valid call of a tenant id that names no tenant and `{}`, so every
   session of `definer-temp-types.test.ts` saw `TENANT_NOT_FOUND`. On `main` the case called it
   (then as erp_client, from `platform-api.ts`) with tenant A and
   `{ colors: { primary: '#123456' } }`, so the update found its row and the function returned
   normally. The stated reason ("no branding changes") does not hold: every session of that case
   is a `withTempObjects` one and is rolled back. The entry now gives `main`'s call (tenant A,
   that branding); the case runs it as erp_admin, the one role that may since `0102`. It passes
   (baseline and both shadow forms agree; no shadow ran as another role).
2. **Repaired: the `usage_add` case under `standard_conforming_strings = off`.**
   `client-functions.test.ts` replaced "`usage_add` refuses a valid day under the setting" by
   "takes a valid day under the setting". That is right, `main`'s `0090` writes the pattern
   `[[:digit:]]` instead of `\d`, and the case's catalog check that no client body holds a
   backslash got stricter (`[]` instead of `['usage_add']`). But nothing then showed that the
   pattern still holds under that setting. Added in the same session: `today`, `20261208` and
   `Dec 8 2026` (each one a valid `::date`, so only the pattern keeps them out) are refused
   `INVALID_BATCH`.
3. **No defect: `0126` and the order of migrations.** Checked on scratch databases migrated with
   the repository's migrator (`migrate({ migrationsDir })`) from the trees of `b8ab994` (T01A),
   `41720b0` (main) and `HEAD`:
   - `rv_fresh`: `HEAD` (0090 before 0100..0126);
   - `rv_exist`: T01A's tree, then `HEAD` (adds 0090, 0095, 0126, 1402 and tenant 0090, 0095);
   - `rv_mainfirst`: main's tree, then `HEAD` (adds 0100..0126, 1499, tenant 0110);
   - `rv_exist_no126`, `rv_fresh_no126`: the same without `0126`; `rv_t01a`: T01A's tree alone.

   `pg_dump -s` plus the database ACL: `rv_fresh`, `rv_exist` and `rv_mainfirst` are identical,
   and identical to the local `erp_dev` and `erp_test`. `rv_exist_no126` differs from
   `rv_fresh_no126` in exactly: `signup_insert` and `provision_tenant` test only the five fixed
   names instead of `platform.subdomain_reserved` (0125), and `GRANT ... branding_set ... TO
   erp_client` (F-02). As erp_client on `rv_exist_no126`: `branding_set` answers
   `TENANT_NOT_FOUND` and `adm1n` is accepted up to `UNKNOWN_PLAN`; on the three complete
   databases `branding_set` is `permission denied` for erp_client (erp_admin: `TENANT_NOT_FOUND`)
   and `admin`, `adm1n`, `app-admin` are `RESERVED_SUBDOMAIN`. ACL of `branding_set`:
   `erp_migrator=X, erp_admin=X` in all three.
4. **No defect: the bodies of `0126`.** `rv_t01a` against `rv_fresh`, with `pg_catalog.` removed
   and the catalog names of types read as their SQL names: the only differences are `int` /
   `integer` / `int4`, `bigint` / `int8`, `interval 'x'` / `'x'::interval` (the same constant),
   `usage_add`'s `\d` / `[[:digit:]]` and `tenant_fn.protect`'s path (both `main`'s `0090`), and
   the database ACL without TEMP for PUBLIC (`0095`). Headers (arguments, results, language,
   SECURITY DEFINER, volatility) are equal; `signup_insert` stays a non-definer function with a
   fixed path. All 74 functions that are SECURITY DEFINER or set a path, in each of the three
   databases, have a `search_path` ending in `pg_temp`. `domain_request` keeps `[.]`.
   The revoke at the end of `0126` is a no-op on a fresh database. `0126` drops and renames
   nothing.
5. **No defect: the frozen files.** `docs/contracts/tenancy.md`: §1.1 has `main`'s TEMP rule,
   §1.3 and §1.4 T01A's (no privilege on `auth`, `branding_set` to erp_admin only), §3 `main`'s
   two rules (pg_temp last, every type qualified, the same for every other definer or
   path-setting function) with T01A's reference to `0121`, §9 `main`'s `withTempObjects` row and
   T01A's `createTestTenant` row. `packages/db/test/contract/platform-api.test.ts`: the merged file
   is T01A's (`5286f6cd…`), which already pins `main`'s only change (`search_path=pg_catalog,
   platform,pg_temp`) and adds the erp_admin-only grant and refusal of `branding_set`. The two
   record lines in `docs/DECISIONS.md` (`merge of:` both hashes) match the files and the
   manifest; `node tools/checks/frozen.mjs --reviewed` passes.
6. **No defect: the shadow cases.** `auth-functions.test.ts` and `client-functions.test.ts` plant
   the caller's objects in `withTempObjects` sessions (TEMP is revoked by `0095`) and now also
   assert that erp_client is refused (`42501`) without it. The premise still shows the shadow is
   found by the caller's own cast (`SHADOWED: ran as erp_client`; the type's namespace is
   `pg_temp_N`), every function still answers as without the shadows, and none ran the caller's
   check as its owner. The counter row of `auth_counter_hit` is read in the same rolled-back
   session through `auth_verification_by_identifier` and must be exactly the one keyed row, as
   before. `definer-temp-types.test.ts` gained the registry types `uuid[]` and `boolean` with
   their null and malformed values; nothing was removed.

## Notes for the chain session (rule 7, not changed here)

- The header of `0126` says `0090` dropped "the hostname rule of 0124" from `domain_request`. It
  did not: `main`'s `0090` writes `[.]` as well, and the two versions differ only in a type
  spelling. Re-creating it is harmless. An applied migration is not edited, so the comment stays.
- `0126` re-creates `provision_tenant`, `signup_insert` and `domain_request` with T01A's bodies.
  A later track that changes one of them must re-create it in a migration of its own after this
  one; today no file of `main` above `0126` touches them.

## Commands

```
pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate
git archive <rev> packages/db/migrations   # b8ab994, 41720b0, HEAD, into the scratchpad
tsx run.mts <db> <dir>...                  # migrate({ env, migrationsDir }) per tree, in order
pg_dump -s -d <db>; psql (function ACLs, proconfig, calls as erp_client and erp_admin)
npx vitest run <the four reviewed test files>
pnpm verify; pnpm kpi:k1 --gate; pnpm kpi:k2 --gate; node tools/checks/frozen.mjs --reviewed
```

Results after the two test repairs: the four reviewed files 1063 passed before them, the two
changed ones 25 passed after; `pnpm verify` ok (501 files, 20913 tests passed, 19 skipped);
`pnpm kpi:k1 --gate` 0 leaks (789 cases); `pnpm kpi:k2 --gate` 100 % (6627 of 6627);
`node tools/checks/frozen.mjs --reviewed` ok (52 files). The scratch databases `rv_*` were made
and dropped by the reviewer; no committed migration or frozen file changed.

## Files changed

- `packages/server/test/isolation-inputs/definer-functions.ts` (finding 1)
- `packages/server/test/isolation/client-functions.test.ts` (finding 2)
- this report
