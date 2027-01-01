# TIMPSS12a: notes of the session for attempt 2 (1 January 2027)

These lines belong to the brief `autobuild/steps/TIMPSS12a.md`. They stand here because the session added them to the brief after the step was issued, and the gate put the brief back. That was the session's mistake, not the builder's.

## Decisions on attempt 1

- The work is good and stays in the tree. Its report (the gate removes the report of a failed attempt) is at `/tmp/claude-0/s/347058023208/scratchpad/s12a-report-1.md`: take over what still holds, and correct what does not.
- `packages/server/test/isolation/intake-cases/support.ts` is protected and is back as it was. Put `register` (and `NUMBERS`, `TimpsCase`) in a new file of that folder, which the step owns, for example `intake-cases/register.ts`, and import it from there. The old text: `git show c4ff9c1d48:packages/server/test/isolation/intake-cases/support.ts`.
- **Scope, decided by the session:** the changes of `preview-read.ts` (finding 2 of the Fable review, the fixed part of `estimatedSeconds`) and of `load-once.slow.test.ts` with `.env.example` (`KIMP4_SEED`) are not part of this step. The session has them built, reviewed and tested right after the whole run that is due behind this step, and before S13a. So they are no reason for `STATUS: BLOCKED`. Name them in the report under `Findings:` as open, with this reason. They are not dropped.
- Run again what the move touches: the gate's `cases …` and `matrix …`, `switched`, `owns TIMPSS12a`, `isolation/intake.test.ts`, typecheck, lint, check. K1 and K2 and the intake folder: the gate runs them itself.

## The lines added to the brief

**Also in this step** (chain session and the review of S10, 1 January 2027):

- The red tests of the Fable review are in `/tmp/claude-0/s/347058023208/scratchpad/fable-review/packages/server/test/intake/` (`fable-load.test.ts`: `A1`, `A1b`; `fable-hidden.test.ts`: `P1`). Look at them only after your own findings. What they prove goes into `review-load.test.ts` in the style of the folder; no file named fable-* enters the repository. If the folder is gone, write them anew.
- **Quota, to be tried, not only read:** several loads of one workspace started at the same moment against one limit of `records.count`, and a load beside other creates. Does the workspace end above its limit? Repair it in the track's own files (finding 3) with a test that is red without the repair; rows already written stay, and the report and the notice say why the load ended. `Quota:` in the report gives the answer in one line: the chain session asked for it. A new code must be allowed by the contract as it is; a change of `contract/intake/{preview,load,report}.ts` is `STATUS: BLOCKED` with the exact line, because other tracks build on it. `importStart` itself is not touched.
- `KIMP4_SEED=<n>` (brief of S10): `.env.example` is yours here, so add its line and read it in `load-once.slow.test.ts` (ask `owner` first).
- `estimatedSeconds` is too low for a small load (1,000 records: says 10 s, takes 26 s): add the fixed part, if it is one constant in `preview-read.ts`.
- A repair of the load changes its mark; S13a then measures KIMP4 and KIMP5 again. Do not run them here beyond one seed.

