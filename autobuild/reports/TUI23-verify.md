# Whole verify of TUI23 on GitHub (order 1031), draft pull request 309

| Steps | Head | Run | Result |
| --- | --- | --- | --- |
| S01 to S03 | 2b3fc837d7 | https://github.com/Abdes77/System_infra/actions/runs/52686921372 | red in `tests (2)` and `tests (4)`, every other job green, `portal` too. All ten failures are T20D meeting TUI05 and TUI08: `link-config.test.ts` (repaired by T20D's own second repair, merged since) and the missing names of the four limits of public links in `plans.test.tsx` (added here) |
| S01 to S10b | bb2ba3fa41 | local, because GitHub's runs were cancelled seven times for the lane or by the 20 minutes' rule | green: `node tools/verify.mjs --only test` exit 0 in 4,776 s, 3,622 files and 162,654 tests passed, 0 failed, 41 files and 89 tests skipped (by their own conditions); typecheck, lint and check exit 0 on the same code in S10b's gate. Not in it: `pnpm test:e2e`, `test:a11y`, second-factor (`test:portal`: 45 passed in S10) |
| S01 to S11 | a9221b9f21 | https://github.com/Abdes77/System_infra/actions/runs/52757795780 | red in `tests (6)`: one test, `packages/runtime/test/print.test.tsx`, "lists the templates of a record type" (it did not wait for the code S10b loads later; repaired in ed29242eac). Every other job green: `static`, the seven other test parts, `browser` 1 to 3, `portal`, `second-factor`, `e2e` |
