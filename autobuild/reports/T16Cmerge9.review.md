# T16C, merge 9 (1cc3c1e7df: track 5c221e45d4, main 2f26226093): review

**Verdict: the merge is right; the full verify may start on this content (HEAD bb056eabaf). No correction needed.**

## Findings

None that needs a change. One point for a later track, not for this merge: the parts of the personal layer that will hold
own fields and own pages (TUP2, TUP3) are still empty. When they come, their tests should include a stock field hidden from a
role (a value of `rt_stock_entry` or `rt_stock_balance`), shown on an own page.

## The questions

- **Nothing lost or doubled.** By script, for all 24 files both sides changed since 37dc321c4c, every line counted in base,
  track, main and merge: 19 are exact sums. The other five differ only as they should: `contract.test.ts` (one title that
  names both sides' keys), `client-role.extras.json` (commas), `tenant-tables.test.ts` (title and count),
  `testing.ts` (the end of the filter) and `billing/support.ts` (below). No other file differs from the side it came from.
- **`billing/support.ts`:** main turned the filter inside `ensureStandardPlan` into the exported `PLAN_FEATURES`; the
  merge takes that form and puts our two exclusions and their comments there. Our old copy of the filter is gone, rightly.
- **`PLAN_FEATURES` and `TENANT_FEATURES`** both leave out `invoicing.core` and every `inventory.*`, and main's `personal.*`.
- **Counts, from base, track and main:** restore 65+4+1 = 70, keep 80+0+0 = 80 (75 without the five counted elsewhere),
  guard 7+3+0 = 10, counter 2, transient 9. Test and list agree.
- **Frozen contracts:** main changed `configuration.md` (new clause 5.14) and `permissions.md` (new clause 5.10); both files
  are main's to the byte, `records.md` and `tenancy.md` are the track's. The four hashes in `tools/contract-frozen.json`
  match the files. Nothing of the track contradicts the two clauses.
- **Can the personal layer or an own page show a hidden stock field? Not on this content.** The layer is a member beside
  `config` in the answer of `config.resolved`; it changes neither the configuration nor a policy, and all four parts
  (`packages/server/src/personal/parts/*.ts`) hold nothing yet. Neither the record store nor the permissions changed in this
  merge. By the new clauses no access decision reads the layer, and a value is given only while the
  owner's own `getMany` returns the record. The four `personal.*` features start off.
- **Does main's news want an entry for stock? No.** `personal_users` is no stock table. The restore's and export's new cuts take
  away only names that start with `personal_` or `personal.`, so stock tables and events stay in both.

## Ran

`/home/user/t16c-verify`, `erp_test` on 5432, `--maxWorkers=1`: 12 files, 185 tests passed, none failed: `contract`
(api-contract), `tenant-tables`, `plan-keys`, `client-functions`, `export-secrets`, personal `attacks` and `load`,
`settings-module/registry`, `shell/entries`, `personal-layer` (export-delete), `stock-ledger`, restore `swap`.
Not run by me: typecheck, lint, check, frozen (reported as exit 0), the contract test that reads
`client-role.extras.json`, `pnpm verify`.

## Read

The merge against its automatic form, the two contract clauses, `personal/parts.ts`, the four parts, `personal/load.ts`,
`procedures/config.ts`, main's changes to `export-columns.ts` and `restore/engine.ts`. The rest of TUP5 and the keeper's
repairs were seen as a list of files only; the commits on top of the merge were not reviewed.
