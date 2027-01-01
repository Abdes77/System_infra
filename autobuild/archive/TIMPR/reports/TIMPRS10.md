STATUS: DONE

# TIMPRS10: Attribute cases that prove their protection

The trial patch `autobuild/steps/TIMPRS10.patch` was applied with `git apply` unchanged. Only the input of the two
tag-of-attributes cases changed: `inPieces` with 25 blocks of 100,000 attributes whose names all differ, filler
one space. Names, expected ends, the 200 MB bound and the time limit are as they were.

## Done when: table of cases

Command: `pnpm exec vitest run packages/intake-files/test/xlsx.test.ts -t 'stays within 200 MB for (a row far down|a tag of millions|such a tag)' --reporter=verbose`.
Each cell is the end and the MB the peak rose by.

| Case | Protected | Fault 1: `LONGEST_TAG`, `LONGEST_TOKEN` = `Infinity` | Fault 2a: `<row/>` for each row left out | Fault 2b: 2a and no `takeCells` in `#place` |
| --- | --- | --- | --- | --- |
| a row far down in one column | `1 x 1`, 2 MB, green | `1 x 1`, 2 MB, green | `4899999 x 1`, 1321 MB, **red** | `4899999 x 1`, 1211 MB, **red** |
| a row far down in three columns | `too_many_cells`, 1 MB, green | `too_many_cells`, 1 MB, green | `too_many_cells`, 1 MB, green | `2999999 x 3`, 840 MB, **red** |
| a tag of millions of attributes | `corrupt`, 1 MB, green | `empty`, 523 MB, **red** | `corrupt`, 1 MB, green | `corrupt`, 1 MB, green |
| such a tag with `<` in a value now and then | `corrupt`, 1 MB, green | `empty`, 613 MB, **red** | `corrupt`, 1 MB, green | `corrupt`, 1 MB, green |

Each fault was planted in `packages/intake-files/src` and taken out again by copying the saved file back.
Afterwards `sha256sum -c` over every `src/*.ts` passed, and `git status --short` showed only
`packages/intake-files/test/xlsx.test.ts`, `docs/DECISIONS.md` and `autobuild/state.json` (changed before this step began).

## Done when: time, 5 runs each (ms as vitest gives them)

"Alone" is the four cases run one after another with nothing else started by this step; "loaded" is the same beside
8 busy loops (4 cores). All 40 runs passed; the busy loops were stopped afterwards.

| Case | Alone | Beside 8 busy loops |
| --- | --- | --- |
| a row far down in one column | 143, 144, 146, 136, 138 | 290, 409, 352, 337, 398 |
| a row far down in three columns | 140, 136, 132, 127, 128 | 339, 379, 401, 344, 304 |
| a tag of millions of attributes | 750, 775, 738, 726, 723 | 1906, 1945, 1804, 2028, 1418 |
| such a tag with `<` in a value now and then | 736, 752, 737, 730, 719 | 2124, 1889, 1757, 1548, 1982 |

All are under 2 s alone and under 4 s loaded.

## Done when: checks

- `node autobuild/steps/timpr-checks.mjs tests 7`: exit 0, "1075 tests pass; fixed 144 of 144, hostile 200 of 200, damaged 2000, slowest 18 ms, peak 119 MB"
- `... frozen`, `... surface`, `... shared`: each "ok", exit 0
- Gate: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0

Verify: the full `pnpm verify` was not run, as the brief asks (the closing runs it).

Documents: one line added to `docs/DECISIONS.md`. `docs/BUILD_REPORT.md` is unchanged: nothing in its TIMPR section
is made untrue by this step.

Deviations: the `docs/DECISIONS.md` line is at the end of the file (rules), not inside an earlier TIMPR block.

Skipped: none.
