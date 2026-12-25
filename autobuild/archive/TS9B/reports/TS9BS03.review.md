# Review of TS9BS03 · Applying records, building and deleting stored totals

No changes needed.

## What was checked

- **`applyRecords`.** Read clause by clause: which records count as changed, what is added and taken away per key, rows that reach 0,
  the two counts, the refusal of a broken row, null and `-infinity` handling, `1` beside `1.0`. Tenant, rollup and type are named in
  every part. Its order (data first, then the rollup row by expected state) rolls everything back when the rollup was switched off.
- **A random comparison of my own** (a probe test, removed again; split layout only): on each storage, 60 rounds of random changes,
  deletions and restores over 40 records, with colliding keys, negative and zero amounts and two currencies. After each round the
  rows equalled the calculation in JavaScript and the sums of the members.
- **Speed at a larger size** (same probe, json type, 40,000 members in 20,000 rows, one run): 159 to 305 ms per batch with no growth;
  1,000 changed records 388 ms; the same ids again 17 ms; a purge batch 31 to 761 ms. The builder had timed the final
  statement to 9,000 members only.
- **Build, states, purge, insert.** `live` is reached from `building` only; `disabled` and `failed` are never left. The horizon of a new
  rollup is read before its first batch, so no change falls between them. Interfaces equal common section 3.
- **Time zone.** Date-times cannot be dimensions (`FIELD_TYPES`), and the hour bucket is computed in UTC, so the session's zone has no effect.
- **The check `rollup-importers`.** Tried on a scratch folder: refused a dynamic import from an app, a folder import from `packages/records/src`
  and `tools/kpi/other.mjs`; accepted `tools/kpi/totals-a.mjs` and `packages/server/src/totals/a.ts`. The new option of `sourceFiles` keeps its default.
- **The tests are real.** Three faults put in one at a time and taken out again (lower versions ignored; rows skipped when only sums change;
  any state may change) each made tagged tests fail.
- **Scope.** Frozen contract files changed: none. Nothing copied from elsewhere, so no `THIRD_PARTY.md` row is due. No duplicate of existing code found.

## Known limits, no change made (low)

1. `rollup-importers` lets any file in `packages/records/src/store/` import the folder, as the brief says. Such a file could pass the
   maintenance functions on through the public entry and the check would not see it. The reviews of TS9BS05 and TS9BS06 should look for that.
2. `isDataError` accepts every SQLSTATE of class 22, as the brief says. A malformed parameter from a caller would also count as bad data;
   TS9BS08 should wrap only `applyRecords` and `buildBatch` with it.

## Commands run

- `node autobuild/steps/ts9b-checks.mjs cases s03` and the same with `legacy`: ok, both.
- `pnpm test packages/records/test/rollup`: 9 files, 440 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `rollup-importers` is in the list.
- `pnpm check:selftest`: ok, 206 fixtures of 38 checks.
- The full `pnpm verify` was not run again (`TS9B-common.md`, "Reviewers"): this review changed no product code.
