# Independent review of the changed build gate of TWS12 (1 January 2027)

By an agent that wrote none of it. Verdict: **may be put in place with the repairs below, but only after the large run of S01 has ended and S01 has passed its review gate.** The new gate computes another hash, so S01's run would count for nothing under it, and bash reads `package-tests.sh` while it runs.

## Found and repaired

| No. | Fault | Weight | Repair |
| --- | --- | --- | --- |
| 1 | The hash left out what tests and checks read: docs (RUNBOOK, ARCHITECTURE, HOWTO, HUMAN_TODO, SETTINGS, contracts, samples and more), .env.example (also sites/health.test.ts), biome.json, turbo.json, .github, autobuild/specs, ab.mjs and coord.mjs. A change there after the run passed | high | gate.mjs: all of these and every file of the root are hashed. Left out: docs/KPI_LOG.md, docs/acceptance, docs/DECISIONS.md, docs/BUILD_REPORT.md |
| 2 | S16 changes such documents, and its gate said "no code was changed": the closing had no whole run on what it closes | high | plan.json: `evidence TWS12S16 verify`; brief S16, HANDOVER, DECISIONS.add. Costs one more large run (GitHub's may count) |
| 3 | GitHub tests a pull request joined with `main` of that moment; the gate compared only the branch's own commit. A run on other code counted | high | `github` refuses when `main` at the start of the run had hashed files this branch lacks, and a pull request that does not go to `main` |
| 4 | What is owed was known from the notes alone. Notes gone, or steps before blocked and the last one `dropped`: the next stack began without a run | high | `owed` and `evidence` also read state.json: a closed step without a paid note is owed |
| 5 | A stack could be paid after `main` was merged into it (`settle`, or the last gate) | high | refused when a merge stands between the stack's first commit and now, or is in progress; the way back is in HANDOVER |
| 6 | Any file with exit 0 and the kind `verify` was a whole run, whatever command it named | medium | the command has to be `pnpm verify` or GitHub's run |
| 7 | S11 lost the protection of nine files of `sites/door` that both old steps (S11, S12) had | medium | put back in plan.json |
| 8 | First step of a stack blocked: the others could never pass, not even with a green whole run | medium | the stack then begins with the first step that was built |
| 9 | A change in `e2e/` alone gave an empty package list, so no run | medium | counts for everybody |
| 10 | `side.sh`: a path without a test (empty folder, only slow tests) went unnoticed beside others | medium | each path has to hold a test that `pnpm test` runs |
| 11 | `evidence` for a closed step without a review file answered "build gate" with exit 0 | low | asks for the run |
| 12 | After a dropped review the earlier reports kept the line `exit 0` though the run was owed | low | put right at the next question |
| 13 | `package-tests.sh`: a result file of an earlier run could be saved if the new one was not written; a server started there would keep the lock | low | file removed first; lock not handed on |
| 14 | A link to nothing was not in the hash | low | it is |

Self-test: 104 cases, all green. 32 are new: 1, 3 to 6, 8, 9, 11, 12 and 14 have cases there. 2 and 7 are in the plan, 10 was tried with stand-ins, 13 was only read and checked for syntax. The fixtures of the old cases name `pnpm verify` now, and the old case "a document does not change the hash" became "a record, a reading or a report does not", because of fault 1. No other old case was changed.

## Tried

- The new self-test over the old code: the new cases of 1, 4 to 6, 8, 12 and 14 and the GitHub cases turned red. (Part of the later reds follow from earlier ones, so not each is a proof of its own.)
- A clone of the repository with the new plan: `stacks`, `validate` (one known warning), hash of the tree equal to hash of the commit (0.9 s), S02 owed, S05 refused, S04 refused without a run, S05 refused with the note deleted.
- `side.sh` with stand-ins: red tests, typecheck, lint, check or database, a missing path, an empty path: each fails.
- Old plan against new by script: no test path, `covers`, KPI, requirement or review lost; the only protection lost by both old steps was fault 7. Each joined command has a limit no higher than the sum of the commands it holds. S05 stands before S06a; S14 is reviewed on fable, high, after every step with guard code but the merge, which has the second pass.
- Briefs S03, S06b, S08, S12 against the new ones, read item by item: every "Done when" item is there.

Not run, as ordered: tests, builds, verify. `package-tests.sh` was not run.

## Open

- Whoever can write in the tree can forge a run file with the right hash and command. No script here can prove otherwise; briefs and HANDOVER forbid it.
- Code that is changed and put back while a run goes on is not seen. HANDOVER forbids work beside a run.
- A step that stands alone and is closed with `dropped` (S14b, S16) is not listed by `owed`. S15 asks for its own whole run; for S16 HANDOVER names the command to ask with.
- A red run followed by a green one on equal code counts, as the briefs allow for the tests "red now and then"; the red one is only in the report, by hand.
- `packages/site/dist/site.js` is ignored by git, read by the site server and not hashed: it is as old as the last `pnpm build:site-script`. True of every local `pnpm verify`, not new here.
