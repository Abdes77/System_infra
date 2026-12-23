STATUS: DONE

# TS10BS06a: one mapping from values to columns for every write of the record store

The work of TS10BS06 was taken over: `git apply --check autobuild/failed/TS10BS06.patch && git apply` went through.
Compared with the brief and with the old code point by point, it needed no repair. The only change added here is the
`- TS10BS06a:` line in `docs/DECISIONS.md`.

- New `packages/records/src/store/row-values.ts` exports `ColumnPart`, `RowValues`, `columnOfField`, `rowValues`,
  `columnSets`, `elementSets`.
- `write.ts`, `links.ts`, `numbering.ts` and `computed.ts` (`computedSets`, `updateComputed`) call it; their copies of
  `CASTS`, `IDENT` and `columnOf` are gone.
- New `packages/records/test/store/row-values.test.ts` holds the four new titles and one test of the computed rule.

Verify: exit 0

(`pnpm verify`, second run: `Test Files 1535 passed | 26 skipped (1561)`, `Tests 59306 passed | 48 skipped (59354)`,
`verify: ok in 1701.1 s`. No file changed after it but this report.)

The first full run failed in one test this step does not touch: `tools/db/prune-test-tenants.test.ts`, "touches no
tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out after 120 s. The file run alone
passed (40 of 40, 29 s), and the second full run was green. TS10BS06 saw the same timeout once, so it looks like a
load-dependent flake of that test.

## Done when

- `pnpm test:contract packages/records packages/permissions/test/contract`: exit 0, `Test Files 102 passed | 1 skipped
  (103)`, `Tests 3670 passed | 4 skipped (3674)`.
- `pnpm test:legacy`: exit 0, `Test Files 156 passed | 1 skipped (157)`, `Tests 6261 passed | 4 skipped (6265)`.
- No test file but the new one changed: `git status --short` lists only `row-values.test.ts` among test files.
- `grep "^- TS10BS06a:" docs/DECISIONS.md`: the line is there, after the `- TS10BS06:` line.
- `grep -nE "field\.column|\.column [!=]==" packages/records/src/store/{write,links,numbering,computed}.ts`: no output
  (exit 1).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The gate's test check, run as written in `plan.json` (the hash of `ts10b-tests.mjs` is OK, `ERP_CONTRACT=1`): exit 0,
  `3817 tests passed, 4 skipped as on main`.

## Differences between the old copies that were kept

- A computed write refuses a `jsonb` or `uuid` column (`has no computed type`); the other writes accept them. It is the
  fourth argument `computed` of `rowValues` (default false), with a comment there.
- The order of parameters and the null rules of the five paths are unchanged; the recorded statements of TS10BS05 pass
  unchanged.
- `create` in `write.ts` still names `data_long` itself: it is the shape of the insert for the split layout, not the
  place of a value.

## For the reviewer

`packages/records/src/move/sql.ts` (TS10BS04, not under "Owns", left as it is) still filters `type.fields` by
`f.column` (`placedFields`) to build the column list of a move's copy and comparison statements. It maps no written
value and calls none of the old copies, but a later step on placements will have to look at it.

Deviations: `rowValues` has the fourth argument `computed` beside the signature in the brief, for the difference above
(line `- TS10BS06:` in `docs/DECISIONS.md`).

Skipped: no live check.

Code search: none; the brief names the existing code (`splitValues`) as the whole step and asks for no package search.
No screen, so nothing for `UI_DEFERRED.md`.
