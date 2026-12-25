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

**25 December, 03:55 UTC.** TS10SS06 closed. TS10SS07 (acceptance) runs since 03:45 UTC, several hours of suites. If the
account stops in it: its agent's logs lie in `.tmp/` and the scratchpad; when no agent and no suite runs, `ab.mjs next` starts it
again, and it may use every suite record of `docs/acceptance/suites.json` that is newer than the commit of TS10SS06.
At the closing merge of `main` (355 commits ahead at 03:45, only `autobuild/FINDINGS.md` in conflict): `main` now has
`packages/server-admin/src/tenant-lock.ts` (tenant row first). `record-type-moves/store.ts` already takes that row first, `for share`,
with SQL of its own: name it in that file's list, in the same merge, and have the merge reviewed.
