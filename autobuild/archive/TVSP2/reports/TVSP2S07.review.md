# TVSP2S07 · Review

Three problems found and repaired, all in test code. No limit was raised and no assertion of an older test was changed or dropped. The 850 s target stays missed (872.7 s cold, 899.8 s warm), as the build report says.

## Findings

### 1. The gate's split failure: this step made the case slower (serious, repaired)

`tools/db/prune-test-tenants.test.ts`, "deleteOldTestRows refuses each case too, with the old rows still there afterwards", ran into its 5 s limit once in split shard 1.

- **Cause:** both. The case was already heavy: after each of its hostile environments it counted the planted rows through `psql`, four calls in split mode, and each call starts several processes. This step's repair of the flaky sign-in sweep added a fifth call for the twins.
- **Repair:** `unswept` counts the planted rows and the twins in one statement per database, over one held connection per database (the local superuser, which `psql` is too). The twins are now read in the same statement as the platform rows.

Time of the case in split mode, the file alone:

| Version | Machine idle (3 readings) | Beside 4 busy processes |
| --- | --- | --- |
| Before the step | 3.1 to 3.2 s | 4.3 s, 5.2 s (failed) |
| As built | 3.7 to 4.1 s | 6.5 s (failed), 5.6 s (failed) |
| Now | 0.45 to 0.50 s | 0.79 to 0.81 s (3 readings) |

- A first version of the repair (fewer `psql` calls) still failed once beside the busy processes, at 5.3 s, so it was replaced by the connections.
- With a sweep of expired codes every 0.4 s the file passes 3 of 3.
- When the refused call is made to delete the planted code, the case fails, so it still proves what it says.

### 2. `pnpm test:contract:indexed` was broken for one file (serious, repaired)

`insertRawRecords` threw when `SAMPLE_FORCE_INDEXED=1` was set and no schema was given. `packages/records/test/formula/load.test.ts` calls it that way, so both of its describe blocks failed in their setup in that mode; before the step its 76 cases passed. No gate runs this command (`docs/HOWTO.md` documents it).

- **Repair:** `insertRawRecords` writes the index entries as `insertRawRecord` does; both use `writeRawEntries` in `packages/records/src/testing.ts`.
- **Test:** the step's own new case "refuses to run where `insertRawRecord` would write index entries" described the gap. It is replaced by "writes the index entries `insertRawRecord` writes when the sample is indexed", which compares the entries and field states of both helpers.
- The four callers and `raw-records.test.ts` pass in ordinary, indexed, legacy and split mode (100 tests each).

### 3. The new `kept-conn.test.ts` could fail beside a slow neighbour (moderate, repaired)

It counted opened connections against the real 200 ms keep time. With each write of `platform.tenants` waiting up to 0.3 s it failed: 6 opened, 3 allowed. The helper itself was right.

- **Repair:** the test loads the helpers beside a clock that stands still and lets the 200 ms pass itself. It also checks now that no connection closes before that. It passes under the same lock.
- The file moved from `node` to `node-fresh` by the detector, with the usual block at its top. `vitest.config.ts` is unchanged.

## Doubts, not repaired

- **Another case of the same file is slow by the same means.** "refuses each case with the old tenant still there afterwards" took 3.6 to 5.1 s beside the busy processes. It has its own 120 s limit, so it cannot fail that way.
- **The build report's line for the prune file** (19.45 s -> 19.94 s) describes the built version. I left it, since the report belongs to the builder.

## Checked without a finding

- **Seeds:** the four files that moved to `insertRawRecords` keep their counts, values, deleted rows and order of ids.
- **`rebuild.test.ts` and `run.test.ts`:** moving the rows back in time replaces the sleeps and is itself checked (one row each).
- **`procedures/support.ts` and `inbox/support.ts`:** a published template version stays, and a failed seed is tried again. The five members still get the same roles.
- **`withKeptConn`:** closes on failure, serves only the databases of the run, and leaves `withConn` as its contract says.
- **`s07-report.mjs`** (changed by the coordinator): accepts only a passed cold and warm pair followed by a run on another tree.
- **No frozen contract file changed**, and no file was copied from elsewhere.

## Commands

- `step-files.mjs TVSP2S07`, ordinary and `--split`: ok, 260 files each (251 through a changed helper), 5,018 passed, 4 skipped, no test or assertion lost against main and the baseline.
- `vitest-projects.test.ts`: 67 passed.
- `guards`, `loosening` (flags 0 -> 0), `scripts`, `layout-frozen`, `s07-report`: ok.
- Typecheck, lint, `pnpm check`: ok. `tools/` is in no typecheck of this repository, so I looked at the prune file with `tsc` by hand: no error on a line of mine.
- Not run, left to the gate as the brief says: `pnpm verify`, the shards, whole `test:split` and `test:legacy`, K1/K2.
- `clean-db.mjs` ran last.

`docs/DECISIONS.md` has three new `- TVSP2S07: (review)` lines.

Changed product files: packages/records/src/testing.ts (test helper; no product code imports it)
Changed sensitive files: packages/records/src/testing.ts, packages/records/test/raw-records.test.ts, packages/db/test/kept-conn.test.ts
Also changed: tools/db/prune-test-tenants.test.ts, docs/DECISIONS.md
