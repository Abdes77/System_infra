# Review of TIMPU2S09a · Acceptance and documents

Five inaccuracies in the new documents, all corrected. No source file and no test was changed, so no test was added.

## Found and changed

1. **Medium, `docs/ARCHITECTURE.md`, "Limits".** It said that whatever is past a limit "is in `unread` with a notice". That holds for lines only (pages, characters, turns, rows). A value whose column or table no longer fits is left out and only counted (`columns_over_limit`); a row on more than 8 lines is dropped and only counted (`row_shape`). Tried with `checkPiece`: of 60 values in one row 48 came back and 12 were only counted; a row on 9 lines was gone, with no line in `unused`. TIMPU would have built its "what is missing" on `unread` alone. The paragraph now says which is which.
2. **Low, the same section, entries left out.** `lines_unused` was named as the sign that a model left entries out. A line that is cited without giving a value counts as used, so the sign can be missing. Now said.
3. **Low, the same section, three details.** A line longer than 1,500 characters is a piece of its own, above the size named. `hidden_only` also needs that no table was found on the asked pages. `packages/server` imports `@erp/intake-docs`, types only; the older line "may be imported by nothing yet" (track TIMPU1) belongs to another track and was left.
4. **Low, `docs/HOWTO.md`, adding a case.** A new `text` document also needs its place in the fixed lists of `intake-extract-cases.test.ts`, or that test fails. Added.
5. **Low, `docs/BUILD_REPORT.md`, "Edits made:".** The test helper `packages/intake-docs/test/process-tasks.ts`, changed by TIMPU2S08D, was missing. Added. The step's own report lacks it too; I did not change that report.

## Checked, nothing to change

- The table of endings against `extract.ts`: 13 of 13, final or not, and what the caller does. The order of the refusals, the budget, the daily requests, what is sent and never sent, the two ways to number a line.
- The estimate in BUILD_REPORT, calculated again: 24 documents, 25 pages, 70 turns, 108,065 tokens in, 86,250 out, 2.157 US dollars.
- The examples: `234` of `1 234` and `£5` of `-£5` are refused; `(250,00 kr)` does give `250,00`.
- The model ids in HUMAN_TODO against `docs/RUNBOOK.md`; one live command only in 12.TIMP-4; the commands and their options against the scripts.
- `Edits made:` against `git diff origin/main...HEAD` of both packages, the lockfile and `.dependency-cruiser.cjs`.
- One row per KPI; KIMP33 null and "not live"; no figure of the stand-in is called quality. The figures 475 rows, 2,072 values and 266 rows were compared with the earlier reports, not measured again.
- The builder's verify log ends `verify: ok in 2486.8 s`, `exit 0`, and is newer than the documents it wrote. It is older than my edits, which touch documents only.
- No path the builder was not allowed to change was changed. No file copied, no dependency, no secret.

## Commands

- All 21 checks of the step in `autobuild/plan.json` exit 0, run after my changes. The acceptance run among them wrote new times into `docs/acceptance/suites.json`.
- The full `pnpm verify` was not run, as the brief says for the reviewer. K6 was not measured again.

Frozen: none
