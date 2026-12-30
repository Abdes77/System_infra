STATUS: DONE

The register in `packages/records/test/owner/callers.test.ts` knows migration 4640 and `share/store.ts`, and the four comparisons of the
store have the value first. No scan, pattern, assertion, title or other entry changed.

Verify: exit 0 in 2756 s

## Done when

1. `pnpm test packages/records/test/owner` passes: `Test Files 7 passed (7)`, `Tests 252 passed (252)`.
   Before the change the same command gave `2 failed | 250 passed (252)`, exactly these two cases of "who writes an owner (records.md §6.8)":
   - "only store/owner.ts assigns owner_id" (also received `packages/server/src/share/store.ts`)
   - "only the files of the list name owner_id" (also received `4640_shared_screens.sql` and `share/store.ts`)
2. `git diff HEAD -- packages/records` shows one file, `test/owner/callers.test.ts`: two added entries; beside them only lines of the
   comment above the list (one line replaced by three).
3. `pnpm test packages/server/test/share`: `Test Files 12 passed (12)`, `Tests 269 passed (269)`, no test changed.
4. `pnpm verify` exits 0 (2756 s, second full run). Before it, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`
   each exited 0.

## The first full run

It ended with exit 1 (`1 failed | 97181 passed`): `packages/server/test/isolation/experiments.test.ts`, "TAB1 attack 6: what A writes
into its tests is in no platform table, queue row, failure, staff audit, log line or answer for B",
`PostgresError: relation "pgboss_t_1798170990_b0deed5b.bam" does not exist`. `placesOf` lists every schema and then queries each table,
and a temporary queue schema of a test running at the same time was dropped in between. This is a race in a test of another track
(TAB1S11), not caused by this step. It was not changed. The file alone passed (28 of 28) and the second full run was green. It can
recur; its owner should leave the temporary `pgboss_t_*` schemas of other tests out of the list, or pass over a relation that is gone.

## What changed

- `packages/records/test/owner/callers.test.ts`: the two entries and the sentence about `tenant.shared_screens`.
- `packages/server/src/share/store.ts`: `$3::uuid = owner_id as mine` (`FIRST`), `$2::uuid = owner_id` (`COUNT_DAY`, `listShares`),
  `$3::uuid = owner_id` (`revokeShare`); a comment of two lines in the head. Parameters and their order are as before.
- `docs/DECISIONS.md`: the line of the brief, as `TAS5S11m`.

Deviations: none. TAS5S11r had not left the comparisons turned (at HEAD all four still had the column first), so this step turned them.
`autobuild/state.json` was already modified when the step started and was not touched.

Skipped: none.

Rule 14: no package search; the change is specific to this product.

Reuse: the existing register and store are corrected in place; nothing new and nothing ported.

For the reviewer: read the diff of the test file line by line. In neither of the two new files is a record's owner written: the `owner_id`
of both is the column of `tenant.shared_screens`.
