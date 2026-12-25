# TS10S, hand-over (25 December 2026, 02:30 UTC)

Session session_016RdqYkaZxWvJuVajQ6qRau (chain F), branch `claude/final-build-ts10s-f`, check-in
`trig_01TTfnUhVkR1qaUjYjAL1sCx` at minute 10.

- **Done:** `main` merged on 24 December (review `autobuild/reports/TS10SMERGE.review.md`: approved);
  TS10SS01 to 04 built and reviewed; TS10SS05 built, gate passed (8e8dbb708).
- **Running:** the review of TS10SS05 on fable at high, over the whole track's permission change. If no
  `autobuild/reports/TS10SS05.review.md` exists and no agent runs: `node autobuild/ab.mjs next` prints it again.
- **Then, in this order:** `node autobuild/ab.mjs pause briefs`; `node autobuild/ab.mjs gate --wait 540` (closes 05 and
  issues nothing); put `autobuild/handoff/TS10S/TS10SS06.md` to `08.md` over the files in `autobuild/steps/`;
  `git apply autobuild/handoff/TS10S/plan.patch`; add the line of `finding.md` to `autobuild/FINDINGS.md`; check that they still fit what
  the review changed; delete `autobuild/handoff/TS10S/`; commit; `ab.mjs replan`; `ab.mjs resume`; `ab.mjs next`.
- **A brief or `plan.json` is never edited while a step is open:** the gate puts it back and refuses the step.
- **Open for others:** what TS10B repairs is order 511 of the board.
- **Closing:** step 6 of `CHAIN.md`; the pull request as a draft; report to session_016RdqYhGuzd8qWTWriut11c.
