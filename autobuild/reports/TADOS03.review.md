No changes needed.

# TADOS03 · Platform tables: review

No product code and no test was changed. No frozen contract file is in the diff. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was checked

- **Catalog against Q41.1901, word by word.** Columns, types, nullability, defaults, keys, `on delete cascade`, the ten indexes and the seeded rows are as written. `schema/platform.ts` declares the same; its test compares the checks by name only, so I compared their text by reading.
- **Free text (Q41.1904).** Every text or json column of the four tenant tables is a closed list or a code. I tried the two json checks by hand: a line break in a code, text before or after one, `{}`, `[]` and `true` as elements, an object, a string and 61 characters are refused; `[]` and 60 characters are taken. A single lower-case word still fits the code form; the brief settles that form, and the closed lists are later code. Only `note` and `reason` of the two platform-wide tables take free text, written by staff.
- **The five extra checks** (`reasons`, `stop_causes`, `origin`, `currency`, `version_for`) are recorded in `docs/DECISIONS.md`. The values of `origin` are those of `docs/design/part-41.md`; the versions Q41.1931 names (`v26`, `202611`, `v27.0`, `v13`, `v1.3`) fit `version_for`.
- **Indexes as rows, nulls included.** The three sorts of the overview are proven by the step's own test on 3,000 rows (first page and a middle page, no sort step). For `ads_change_index` I ran `explain` on 20,000 evenly spread rows in a temporary copy, rolled back:
  - no filter: `(K)`; platform and state together: `(platform, state, K)`; both without a sort step;
  - platform alone, state alone: the planner took `(K)` with a filter, not the index made for them. Filters this common make that cheaper; I did not try a rare value;
  - the open changes of one tenant: the partial index, then a sort of about 29 rows.
- **Rights, deletion, restore.** `erp_client` gets 42501 for the four verbs on all seven; the deletion case proves both sides (gone for A, unchanged for B) and clears its rows; the four `keep` entries match Q41.1903.
- **Tests.** Each check has a refused value, and a check without one fails the test. The late lower number is run on the text of 4180 itself.

## Commands run

- `tado-checks.mjs tests packages/db`: exit 0, 108 files, 2,999 tests
- `tado-checks.mjs tests` on `ads-overview-tables.test.ts`, `packages/server-admin/test/export-delete` and `test/restore`: exit 0, 16 files, 172 tests
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 2,517 cases
- `pnpm db:migrate`, `pnpm db:migrate --target test`: 0 files applied
- `tools/verify.mjs --only typecheck` (from the cache), `--only lint`, `--only check`: exit 0
- `tado-checks.mjs scope`, `protected TADOS03`, `verified TADOS03`: exit 0

The full `pnpm verify` was not run again (contract section 1: only after a change of product code). `verified TADOS03` accepts the session's record of it for this code.

## For a later step

`ads-overview-tables.test.ts` expects exactly the five seeded platforms in the shared test database. A later test that leaves an `amazon` row in `ads_platform_facts` would turn it red; such a test belongs in a scratch database (contract section 5).
