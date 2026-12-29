# TSCH2S01 review

No changes needed.

Reviewed: the builder's own commit `4e1b7119b` (`git show`), as the brief asks, not the wider range, which also holds a merge
of main and plan commits.

One departure from the brief: the builder's report was printed by my first command, before I had formed my own findings. I
have therefore checked its claims against the code, the database and the logs, and not relied on them. This step gets a second
independent look in TSCH2S08b.

## What was checked

- **Isolation.** In `erp_test` both new tables have a primary key that starts with `tenant_id`, forced row security with the
  `tenant_isolation` policy (`using` and `with check`), and no foreign key. A row of A is not seen in B, and B cannot write one
  for A (42501): the test does this as `erp_client`, with a committed row that it purges.
- **`busy_cache` holds spans only.** Beside the tests I ran the three form checks (array, objects, spans) on about 900 generated
  lists: 17 values for `start` against 17 for `end` (text, null, numbers, nested lists and objects, a line feed or carriage
  return before or after, full-width digits, a lower-case `z`) and ten other elements (extra keys, an empty key, a nested
  list), each alone, first and last. Only pairs of two ISO UTC times were accepted; no case ended in an unknown (null) answer,
  which a check would let through.
- **`caller_key`.** Lower-case UUID or 64 lower-case hex characters by kind, in both tables; half a pair is refused on a hold,
  and a null is refused by the columns of an offer. An unknown kind makes the key check null, but the kind check refuses it. No
  name, address or raw 43-character token fits.
- **Index `3733`.** Made concurrently, in a file of its own, valid in the test databases. With 20,000 holds, as `erp_client`
  with row security, the caller's query `for update` uses `schedule_holds_caller_idx` with all four columns in the index
  condition, with a custom plan and with a generic one.
- **Restore kind `keep`.** Right for both: the calendar row points at `integration_connections` (also `keep`) and caches the
  outside calendar; offers are short-lived. The holds stay `restore`, and their new columns are nullable.
- **Migrations.** Additive, exactly four tenant files, no platform `373*` file, no extension, no applied file rewritten. The
  checksums recorded in `erp_dev` and `erp_test` are those of the committed files. The Drizzle definitions match the SQL.
- **`schedule-tables.test.ts`, line by line.** Only the names of this step were added; `[...TABLES].sort()` became the same
  list with the two new tables. The counts in `tenant-tables.test.ts` (outside "Owns", reported) go up by the two new tables
  and stay exact.
- **The two added checks** (reported as a deviation) are justified: type and size alone would let an event's title in.
- **Duplicates.** None: no second connection or token table and no second event id column.
- **Copied files, frozen files, secrets.** None copied, none changed, none in the diff.

## Commands run

- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice: `0 file(s) applied` each time.
- `pnpm check:migrations`: `migrations ok: 150 migration files`.
- `pnpm test` with the four files of "Done when": 4 files, 55 tests passed.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: not run by me, because I changed nothing but this report (`autobuild/steps/TSCH2-common.md`). The
  builder's log `.tmp/tsch2-verify.log` ends with `TSCH2-EXIT 0 in 1700 s`, and the step's code and test files I checked (the
  migrations, the Drizzle schema and the two schedule tests) are all older than the start of that run.
- K1 and K4: not run by me; the committed `autobuild/kpi.json` has 98 of 98 tenant tables covered (K1), and K4 with `3730` to
  `3733` applied under load.

## Notes for later steps (no defect of this step)

- TSCH2S04: `busy_cache` takes times with `Z` and at most six decimals of a second. Microsoft Graph writes seven and no `Z`,
  so spans must be stored from `toISOString()`. The checks do not refuse an impossible date or an `end` before its `start`; the
  code that writes the spans must.
- TSCH2S05a and TSCH2S05a2: `inbox_lead` means the lead's record id in `schedule_holds` but the conversation's id in
  `schedule_offers`, as the brief says. The two keys must not be compared with each other.
- Release: if building `3733` is ever cut off, `if not exists` skips the invalid index it leaves on the next run, and the file
  is recorded as applied. The runner has no check for this; it is so for every concurrent index in the repository. Drop the
  invalid index before running again.

Frozen contract files changed: none.
