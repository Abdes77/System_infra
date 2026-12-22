# TINB4 is paused (22 December 2026)

The owner asked on 22 December 2026 to pause all sessions while the work of the three accounts is
coordinated (passed on by session_016VpDmnaWtSiqbzQitK2wtr). Resume only on the owner's word.

- **Where it stands:** 0 of 12 steps done. The plan is written, reviewed and checked against the
  main merged on 22 December (merge commit a16a3a8f6, main at 6befe96f). Current step:
  TINB4S01, attempt 1 of 4, build phase. Its builder was stopped by the weekly limit on
  18 December and left no change in the tree. That stopped start counts as attempt 1 in
  `state.json`, although no gate ran.
- **Unfinished work:** none, so there is no patch. No product code of this track exists yet.
- **Results already measured, findings and decisions:** `autobuild/PLAN_REVIEW.md`, section "Plan
  check after the merge of main, 22 December 2026" (gate form, ids, reuse lines, what is green, red
  and not run). Do not repeat that check unless main is merged again.
- **Open before S01:** `pnpm kpi:k1 --gate` failed 1 of 2,510 isolation cases on this tree, which
  holds no code of this track. The case is not known, and a real leak is not excluded. If it is
  main's, it is for the keeper of main.
- **To look at again:** S10 gives the full `pnpm verify` its own 2,400 s timeout (as T13F did) and
  leaves the `verify` suite out of `accept:run`. No existing limit is changed, but check it against
  the rule "no limit raised" before S10 runs.
- **Overlap:** TINB2 (chain A, 18 of 20 steps, not on main) edits the same inbox code: the ingest,
  the key kinds a channel proves, `isolation-jobs/inbox.ts`, the part-36 matrix. Whichever lands
  second adapts. TEVL2 waits for TINB4.

## To resume

1. Enable the check-in `trig_016xENv9938aW6vvDnrNavtM` again.
2. Do not merge main again before the pull request is at the head of the lane (COORDINATION.md
   section 3), unless the new coordination says otherwise.
3. Name the failing K1 case, with nothing else running:
   `pg_ctlcluster 16 main start; pnpm test packages/server/test/isolation --reporter=default --reporter=json --outputFile.json=.tmp/tinb4-k1.json`
4. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs start`, and start the builder of
   TINB4S01 that it prints. In a new session or account: `node autobuild/ab.mjs takeover` first.
5. Delete this file.
