# TS10S, hand-over

Session session_016RdqYkaZxWvJuVajQ6qRau (chain F), branch `claude/final-build-ts10s-f`, check-in
`trig_01TTfnUhVkR1qaUjYjAL1sCx` at minute 10.

- `autobuild/state.json` says which step is open; `node autobuild/ab.mjs status`, then `next` (it prints the open step's agent
  again; start it only when none is running) or `gate --wait 540` when its report is there.
- Merge of main of 24 December: reviewed, approved. TS10SS01 to 05 built and reviewed (05 on fable, the permission review of the
  track). Briefs 06 to 08 fitted to it on 25 December.
- A brief or `plan.json` is changed only between steps: `ab.mjs pause`, `gate`, change, commit, `replan`, `resume`, `next`.
- What TS10B repairs is order 511 of the board. TS10S-05-1 in `FINDINGS.md` is for the keeper.
- After TS10SS08: step 6 of `CHAIN.md`; delete this file; the pull request as a draft; report to
  session_016RdqYhGuzd8qWTWriut11c.
