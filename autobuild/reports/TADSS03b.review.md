# Review of TADSS03b: Tables: plans and the journal

No changes needed.

No code or test was changed, so the builder's full run still counts (`verified TADSS03b`: ok). The only edit is the
"Fable owed" line at the end of `autobuild/FABLE_OWED.md`, as the brief asks. No frozen contract file changed. Nothing was
copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

- **Columns, checks, indexes, rights** of migration 4112 against the brief, Q41.1111, Q41.1114 and design section 7: nothing missing.
- **The checks the builder added** against the briefs of TADSS15a, 15b, 16b, 17, 18b and 22a and Q41.1150 to Q41.1163: I found no
  move there that they would refuse.
- **One change written twice.** Fifty real connections, open before the first insert, wrote one `change_key`: one row was accepted,
  49 were refused by `ads_changes_change_key_key`. This was a temporary test, removed again; the step's own test uses ten
  connections with five inserts each. An upper-case or padded form of a key is refused by its format.
- **States by hand** in `psql` (`erp_test`, as `erp_client`, one transaction, rolled back). Refused: `open_step` as JSON `null` and
  as a number, a need in `applied`, a running plan moved to `draft`, a `current_version` below `running_version`. What was accepted
  and should not occur is listed below.
- **Drizzle against SQL.** The texts of all 41 checks were compared by script: the same. Columns and indexes were compared by eye.
- **Tenant isolation and rights** by reading the step's test, which passes: row security on and forced, tenant B reads, changes and
  plants nothing, DELETE refused for `erp_admin`, UPDATE of a version refused for both roles, also by `on conflict do update`.
- **`base-tables.test.ts`** (outside "Owns") is not weaker: the comparison is still exact, and it now also asserts that `erp_client`
  holds the three DELETE rights.
- **Restore kind** `keep` is right: a journal rewound to `ready` would send again.

## Commands run

- `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each: `0 file(s) applied` every time.
- `tads-checks.mjs tests` with the two paths of the brief: 104 passed.
- `pnpm test packages/db`: 109 files, 3152 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 2538 cases, tenant tables covered 103 of 103.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (typecheck answered from its cache).
- `tads-checks.mjs` `free`, `scope`, `attacks --step TADSS03b`, `owed`, `verified`: ok (no attack case names this step).
- Not run: the full `pnpm verify` (contract section 1), and the split run the builder reports.

## Known limits, left as they are

The brief settles the checks and the rights, and names none for these; the code must hold them.

- **For TADSS15a: the key can be rewritten.** Both roles have UPDATE on the whole of `ads_changes`. By hand, a row's `change_key` was
  updated and the old key was then accepted for a second row. `moveChange` must never take `change_key`, `account_id`, `action` or
  `raising` in `set`, and a test should say so.
- **For TADSS15a: accepted by the database.** `sending` with `attempt` 0; `sent_at` before `first_sent_at`; `waiting` without
  `next_at`; `failed` without `error`; `proposed` with a `sent_at` and an approval; `partial` with no finished step; `action`, `basis`
  and `reason` as JSON `null`.
- **For TADSS22a: a deleted change frees its key.** `erp_client` can delete any change, also one in flight. Keys do not hold the plan
  version (Q41.1163), so after 25 months only the mirror (`ads_objects`) still shows that a create of a running plan was done.
- **For TADSS22a: no column says when a plan ended.** `updated_at` serves only while nothing writes to an ended plan; a later write
  delays the cleaning, it never makes it early.
