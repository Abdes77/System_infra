# TIMPRS10 review

One problem found and fixed. The change is in the input of the two cases only; `packages/intake-files/src` is untouched.

## 1. The case with `<` proved the same protection as its neighbour (medium, fixed)

`src/xml.ts` has two protections against a long tag: the look at an open tag longer than `LONGEST_TAG` since its last
`<` (`isOpenTag`), and the two checks of `pending` for a tag whose values hold a `<` now and then. The second case is
there for the latter. The trial patch made the text between two `<` 1.2 MB, longer than `LONGEST_TAG` (1,048,576), where
it had been 0.99 MB. So `isOpenTag` refused it too, at 1 MB, and with both `pending` checks removed it stayed green.
The brief's fault 1 removes all protections at once and cannot show this.

Changed in `packages/intake-files/test/xlsx.test.ts`: 40 blocks of 50,000 attributes in place of 25 of 100,000
(0.6 MB between two `<`, 2 million attributes, 25 MB), with the reason in the comment. Names, ends, bound and time limit
are as they were. The TIMPRS10 line of `docs/DECISIONS.md` has the new readings.

This replaces the table of `autobuild/reports/TIMPRS10.md`, measured again in a scratch copy (end, MB):

| Case | Protected | Fault 1: both limits `Infinity` | Both `pending` checks removed | Fault 2a: `<row/>` for each row left out | Fault 2b: 2a and no `takeCells` |
| --- | --- | --- | --- | --- | --- |
| a row far down in one column | `1 x 1`, 2 | `1 x 1`, 2 | `1 x 1`, 2 | `4899999 x 1`, 1298, **red** | `4899999 x 1`, 1312, **red** |
| a row far down in three columns | `too_many_cells`, 1 | `too_many_cells`, 1 | `too_many_cells`, 1 | `too_many_cells`, 0 | `2999999 x 3`, 783, **red** |
| a tag of millions of attributes | `corrupt`, 2 | `empty`, 492, **red** | `corrupt`, 2 | `corrupt`, 2 | `corrupt`, 2 |
| such a tag with `<` in a value now and then | `corrupt`, 69 | `empty`, 475, **red** | `empty`, 475, **red** | `corrupt`, 61 | `corrupt`, 69 |

With the step's own input the last case read `corrupt`, 1 MB, green, in the column "Both `pending` checks removed".

Time in ms, 5 runs each, all passed (limits 2 s alone, 4 s beside 8 busy loops):

| Case | Alone | Beside 8 busy loops |
| --- | --- | --- |
| a row far down in one column | 150, 146, 148, 149, 148 | 391, 394, 360, 372, 403 |
| a row far down in three columns | 148, 143, 142, 142, 138 | 373, 558, 395, 377, 408 |
| a tag of millions of attributes | 652, 652, 649, 648, 624 | 1410, 1765, 1571, 1418, 1497 |
| such a tag with `<` in a value now and then | 1030, 1027, 1003, 975, 962 | 2100, 2210, 2272, 2335, 2198 |

These times and MB come from a scratch copy with a plain vitest configuration, not the repository's own.

## Checked without a finding

- Scope: only the paths the step owns changed. The TIMPR section of `docs/BUILD_REPORT.md` stays true (1,075 tests).
- No name, end, bound, time limit or number of tests was loosened. No frozen contract file changed, no file was copied.

## Commands after the fix

- `node autobuild/steps/timpr-checks.mjs tests 7`, `frozen`, `surface`, `shared`: exit 0 (1,075 tests pass).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- The full `pnpm verify` was not run: the brief leaves it to the closing.
