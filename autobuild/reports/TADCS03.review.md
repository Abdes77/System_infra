# TADCS03 · Review

No changes needed.

No file of the step was changed, 4160 included, so the local databases were left as they are. No frozen contract file is in the diff.

## What was checked

- **The brief against the file**: every table, column, null, default, key, index and check of 4160, line by line, with Q41.1701 and
  the changes of the brief. All nine tables: `tenant_id` first in the key, `tenant_fn.protect`, `keep`, a factory, a Drizzle table.
- **Drizzle against the catalog**: the tests compare the names of the checks, not their text. I put the 48 Drizzle checks on copies of the
  tables in a rolled-back transaction: 48 of 48 have the same definition as the migration. The two partial indexes have the same `where`.
- **Constraints**: the table test refuses at least one row for each of the 48 checks, by name, and I ran it. By hand in `psql` as `erp_client`
  I tried a selection only: JSON `null` in `error`, a currency of non-ASCII capitals, a line end behind a reason and behind a hash (all
  refused); a minimal `skipped` row, a claim, a target moved to a reconnected account (all accepted); a "no" written for another
  tenant (refused by row level security).
- **Isolation**: tenant B and no tenant, both roles, in the shared and the split databases; rights of the three roles; K1.
- **A legal row that is refused**: looked for along the claim, the second look, a halving, a correction, an erasure in each state, a
  reconnected account and the attack cases of the erasure group. One was found, at an extreme: note 1.
- **Honest tests**: nothing weakened; the raised counts (47 and 45 `keep`) match the nine tables.
- **The builder's deviations** (the code inside `error` is not checked; `jsonb` holds an object; lengths of `event_key` and `feed_cursor`)
  are right: a platform's own code such as `5615` would be refused by the pattern of our codes.
- Licences: nothing copied, no dependency.

## Commands

- `pnpm db:migrate` and `pnpm db:migrate --target test`, twice each: `0 file(s) applied`
- `tadc-checks.mjs free`, `scope TADCS03`: ok; `tests` with the two files: 122 passed
- `base-tables.test.ts` with `packages/db/test/restore`: 35 passed; the split databases (`ERP_TEST_ENV=split`), three files: 133 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- `pnpm kpi:k1 --gate`: 0 leaks, 2,546 cases, 105 of 105 tables. A first run was cut off by a restart of the machine; this is the second.
- The full `pnpm verify` was not run (TADC-common.md section 1).

## Facts of Q41.1705 to Q41.1721 without a column

None that stops a later step. Three have no place of their own:

- **When the last scan ran** (`results.setup`, Q41.1726). `checked_at` is the instant up to which the feed was read and stands still while the
  people table is filled. TADCS14b shows `checked_at` under that meaning, or adds a column while 4160 is not merged.
- **That a sale was already counted in `unmatched`.** A look goes after 14 days; an edit afterwards begins a new one and the sale is counted
  again. The same holds for `imported` and `restored`, which leave no row. The numbers are of looks, not of sales (TADCS09d).
- **The claim id of a route** (TADCS10b). TADS's spec gives `ads_route_put` none; `4119` is not there to be read yet.

## Notes for later steps

1. `choices` over 64 KiB is refused: 50 entries with ids of 500 characters and names of 200 four-byte characters. With two-byte names 50 fit.
   TADCS10b cuts the list by size too.
2. `alarmed` is refused over 64 KiB, about 850 entries of code and account; a refused write would stop the scan's transaction. Whoever writes
   it drops the days that are past (TADCS09d, TADCS14a).
3. A row with `record_id` and `sale_hash` both null is accepted, as the brief asks. It would let a restored sale get a second result, so
   TADCS13a has to set the hash in the statement that empties the id.
4. When only the link of a deleted lead goes, `person_ref` can still be that lead's id: TADCS13a has to set it to the oldest lead left.
5. A row healed from `sending` to `doubt` must lose its `claim_id`, else a late record of the old claim still matches (TADCS12b).
