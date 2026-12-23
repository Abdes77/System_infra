# TADIS03 · review

One weak test corrected. No fault in the migrations, the Drizzle tables or the lists; `4150` and `4151` are unchanged, so the
local databases were not made anew.

## Found and changed

1. **Low, test.** "The Drizzle tables equal the catalog": the index comparison in `ads-lead-tables.test.ts` cut the `WHERE` off the
   catalog's side and did not look at Drizzle's, so a partial unique index described as a whole one would have passed. It now
   compares whole or partial too. Proven: with `.where(…)` taken off `record_origins_first_idx` the case fails (then put back).

Changed after the full run: `packages/db/test/ads-lead-tables.test.ts` (a test only).

## Checked

- Columns, keys and indexes against Q41.1602 and Q41.1603 and the additions of the brief: all there. `forms_listed_at` is a further
  one, with its DECISIONS line.
- The Drizzle definitions built as temporary tables and compared with the catalog (types, not null, defaults, text of every check,
  indexes with predicate; 179 entries): equal. The one line that differed, `attempts` `0` against `'0'::smallint`, comes from how
  my script wrote the default.
- By hand in `psql` as `erp_client`: a row of another tenant, `truncate` and switching row security off are refused; a JSON `null`
  as box, a count moved below 0, a country of three letters or none are refused; `on conflict do nothing` on the receipt key drops
  the same lead and takes LinkedIn's second `at`. All six tables have row security enabled and forced.
- Legal leads against the checks: ids of the Meta wire have at most 20 digits, LinkedIn's lead ids at most 100 characters; random
  ASCII ids at both limits (500 and 200) fit the unique index; 1,000 bells of Meta are about 70 KB of the 128 KiB. The largest
  sealed box is 1,005 KiB by calculation (seven bytes per character, base64), which leaves about 290 bytes per field for marks
  such as `cut`. I did not seal a box with `sealSecrets` itself. The wires of Google and TikTok are not in this checkout.
- No name of TADK, TADH or TADS, no copied file, no secret, no stub.

## Commands

- `pnpm db:migrate` and `--target test`, twice each: `0 file(s) applied`.
- `ads-lead-tables`, `tenant-tables` and `tenant/base-tables` tests: 106 passed.
- `pnpm test packages/db`: **the first run was red** (`resolve-tenant-domain.test.ts` hook over 10 s, `isolation-probe.test.ts` over
  5 s) while I ran typecheck, lint and check beside it. Run again with nothing beside it: 108 files, 3,060 passed. Both failures
  were time limits; that the load caused them is likely, not proven.
- `pnpm kpi:k1 --gate`: 0 leaks, 2,534 cases, 102 of 102 tables.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tadi-checks.mjs free`, `scope TADIS03`: ok.
- No full `pnpm verify`, as the brief says.

## For later steps (nothing to change here)

- **TADIS11c, `scope_lost` "after 7 days of `auth`, `permission` or `no_account`"**: no column holds since when a scope is refused.
  `last_error` with `last_full_at` older than 7 days comes near, but calls six days of outage and one `auth` a lost scope, and has
  no instant where no read was ever complete. The step has to choose this or add a column.
- **`updated_at` has no trigger.** TADIS12a and TADIS14a judge how long a receipt has been `writing` (5 and 10 minutes), and no other
  column tells it: each write of a receipt must set `updated_at`, and nothing else may touch a `writing` row in between.
- **TADIS10b**: a `click_id` over 1,000 characters refuses the whole page's transaction, not only its lead. Leave it out first; test it.
- **TADIS13a**: `expected` is held to 1,000 ids by the writer only; the check knows bytes, not entries.
- **A tenant restore** keeps the receipts and rewinds the records: a lead that came after the snapshot has its receipt `done` and no
  record, and is not read again. This follows from `keep`, which the brief settles; the runbook of the track should say it.
