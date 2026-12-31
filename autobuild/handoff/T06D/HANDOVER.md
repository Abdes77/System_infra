# T06D: hand-over (25 December 2026)

- State: all steps and the repairs T06DR01 to T06DR03 are done and reviewed on Fable. Pull request 212 is open and in the lane. The run is
  archived in `autobuild/archive/T06D/`.
- On GitHub: e5022667d, which holds main 869ea4c4d; its closing runs passed. Local only, by board order 675: the merge of main d4c2ca2bc and
  its review (this commit and the ones before it).
- Next, at "at the head": merge the newest main (`autobuild/archive/T06D/MERGE_NOTES.md` names every line T06D adds to files others
  move), typecheck, lint, check, the tests of the changed packages, `frozen --reviewed`, `e2e-gate --reviewed`, K1, K4, one push.
- If the local commits are lost: merge main into e5022667d again by MERGE_NOTES and the report
  `autobuild/archive/T06D/reports/T06Dmerge1.md`; the merge then needs its own review again.
- Open, all low: T06D-O1 to O5, R1 (order of the cron list), R2 (tests of `trials.extend`), R3 (meter on a database older than Stripe).
  The steps are with the chain session of chain E.
- Not verified: anything against live Stripe (`docs/HUMAN_TODO.md` item 5.3). `kpi:meter` is not in the acceptance run yet.
