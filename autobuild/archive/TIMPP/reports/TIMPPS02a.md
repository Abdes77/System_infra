STATUS: DONE

`matchProfile` is in `packages/intake/src/profile-match.ts` (rules C1 to C3), exported with `ProfileMatch` by two lines in `packages/intake/src/index.ts`. `packages/intake/test/profile-match.test.ts` holds the tests; `profile-samples.ts` got two small helpers, `leftOut` and `profileOf`. Three lines in `docs/DECISIONS.md`: C1's order of deciding, C2's denominator, two tables of one name.

## Done when

**`pnpm verify` exits 0**: run in the background to its end with this step's code in the tree; only this report was written after it. Last lines: `Test Files  1489 passed | 26 skipped (1515)`, `Tests  56964 passed | 48 skipped (57012)`, `verify: ok in 1624.4 s`, `exit 0`. None of the skipped tests is in this step's files.

Verify: exit 0
Verify time: 1624 s

**`profile-match.test.ts` passes with 13 titles `match:`, 2 `order:`, 1 `speed:`**: the step's own check (`pnpm exec vitest run packages/intake/` with the title counter, `'match:#13' 'order:#2' 'speed:'`) gave `1132 tests, every label counted`, exit 0. The file has 17 tests: those 16 and one `headers:` for the function of C3. "A renamed header out of a group's aliases" is tested both ways: renamed to another alias of the group (recognised) and to a word outside them (not recognised).

Time: 684 ms in the full verify (limit 2000 ms, one call after a warm-up); 600 to 850 ms with the file alone, up to 1.3 s with four busy processes beside it on 4 CPUs. The case is 100 tables of 500 columns against 40 profiles of 262,144 bytes less under 1,000, each accepted by `profileSchema`: every header is in every table of every profile, all 1,600 tables fit with equally many groups, and the file name decides.

**The package still builds for the browser**: `pnpm exec esbuild packages/intake/src/index.ts --bundle --platform=browser --format=esm --log-level=warning --outfile=.tmp/intake.js`, exit 0, no warning.

The plan's other checks that do not read this report, each exit 0: no word of the CRM template or vendor name in `profile*.ts`; `profileSchema` and `matchProfile` are exported; the two files exist. There is no `packages/intake/test/surface.test.ts` in the tree, so nothing was added to it. `typecheck`, `lint` and `check` also passed by themselves.

## For the next step (TIMPPS02b)

`groupHeaders(columns, recognise): Map<groupId, header>` is exported from `profile-match.ts`, not from `index.ts`. The group id is the first alias; the value is the header as written in the file. Of several headers that fit one group the first in alias order is taken; of two equal once normalized, the first column. Every column that is not a value of the map is an unknown one.

## Rule 14

Nothing was searched or copied: which of our profiles a table belongs to is our own rule over our own format. Headers are compared with the existing `normalizeHeader`. No new dependency.

Deviations: none.

Skipped: none.
