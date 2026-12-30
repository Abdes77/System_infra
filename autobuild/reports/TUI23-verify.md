# Whole verify of TUI23 on GitHub (order 1031), draft pull request 309

| Steps | Head | Run | Result |
| --- | --- | --- | --- |
| S01 to S03 | 2b3fc837d7 | https://github.com/Abdes77/System_infra/actions/runs/52686921372 | red in `tests (2)` and `tests (4)`, every other job green, `portal` too. All ten failures are T20D meeting TUI05 and TUI08: `link-config.test.ts` (repaired by T20D's own second repair, merged since) and the missing names of the four limits of public links in `plans.test.tsx` (added here) |
