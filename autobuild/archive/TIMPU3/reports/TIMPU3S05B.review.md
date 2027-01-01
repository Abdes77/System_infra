# TIMPU3S05B · review

No changes needed.

## What was checked

- **cli.ts**: the picture cases come after the text cases, also with `--live`. `reading.pictures` is there only when a picture case ran,
  and every member of before is computed from the text runs alone. The added test compares it with a run of the text case by itself. A
  picture reading that threw counts all its rows as missing. The row figures (runs, share passed, tokens, price, seconds) count the
  pictures too; that is written in docs/DECISIONS.md.
- **KIMP34**: the three marks, the 11 documents and the rows needed. The half `read` holds 7 scans and 4 photos, handwriting is not in
  `target`, and `--repeat` does not raise the number of documents. The marks for rows and invented values have no rounding slip at the
  exact limit (tried up to 5,000 rows and 20,000 values). A stand-in report is refused; a live one without `pictures` gives KIMP34 no
  value and KIMP33 as before.
- **KIMP35**: `GUARD_MIN` is 38, the number of guard cases of the two files that are not live-only.
- **Sizes**: same form and shared functions as intake-extract-sizes.ts; `--live` without a key ends with exit 2 and one line. `LIMITS` is
  unchanged.
- **Tests**: only the four places the brief names were changed in `tools/kpi/test/intake-extract.test.ts`, and none is weaker: one failed
  guard case and one case too few still miss the target.
- **Scope**: nothing in packages/server/src, no case, no frozen contract file, no copied file, no secret, no row in the KPI log.

## What was run

- All 12 checks of the step in autobuild/plan.json: exit 0 each. KPI gate: KIMP33 and KIMP34 not live, KIMP33I 0 of 438, KIMP35 38 of 38;
  `64 tests passed`; ai:eval 64/64, 7/7, 30/30, 10/10.
- The sizes command on the stand-in, which no check and no test runs: exit 0 in 12 s, with the figures of the builder's report (896: 138 of
  142 rows; 448: 136 of 142).
- Not run: the full `pnpm verify`, as the brief says. The builder's log ends with `exit 0`, and no code changed since.

## Open, not a fault of this step

- `measureBands` is proved only by running the command by hand, as with the text sizes. TIMPU3S07 should run it once on the stand-in
  before a live run is paid for.
- A picture test file that fails with no result also raises KIMP33I by 1, by the rule that stood there for one file. It errs on the safe
  side and is described at the head of tools/kpi/intake-extract.mjs.

Tests corrected: none by the review.
