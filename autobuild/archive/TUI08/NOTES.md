# TUI08: what the state file does not say

`state.json` is archived as it stood; no step was marked by hand. It says 5 of 28 done, and the product says more:

- S01 to S05 were closed by their gates.
- S06 to S16, S16b and S16c were built outside `ab.mjs`, on the chain session's word (24 December 2026), so their gates never ran. Each was read
  by an agent that did not build it: `reports/TUI08S*.review.md`; S16b (the entries in the shell's registry) came in with the merge of main and has no
  report or review of its own; S06: `autobuild/handoff/TUI08/S06-review-report.md`; the pictures: `reports/TUI08S16c.md`.
- S18 (documents) is written, without its report.
- S17 (acceptance) was not run as its brief says: no local `pnpm verify` ended with exit 0. In its place stand GitHub's jobs on f31e1ecc05, all green
  (run 52673029004: static, tests 1 to 8, browser 1 to 3, second factor), and K1 `--gate` on the same commit, 0 leaks in 4,732 cases.

- The count of tests (`tools/test/count-baseline.json`) was not written anew: it needs the reports of one complete local verify. The last one, on
  f31e1ecc05, was stopped on the chain session's word after 1,491 test files without a red.

Landed as pull request 232, main e7da8fba17, 30 December 2026. What is owed and known: `autobuild/handoff/TUI08/HANDOVER.md`.
