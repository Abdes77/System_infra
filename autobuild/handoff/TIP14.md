# Hand-over of track TIP14 (chain F), 25 December 2026, 03:51 UTC

- State: `node autobuild/ab.mjs status`. TIP14S01 and TIP14S02 are built and reviewed; each had a second, adversarial reading (print does not ask `shown`: documents of S05; two faults of the block: part C of TIP14S03).
- The briefs of S03 to S05 hold the corrections from the reading of `main` and the open branches.
- TIP14S03 is built; its review comes next or is done (`status` says it). **Before TIP14S04 is started**: `python3 -I autobuild/handoff/TIP14-briefs.py` once (recipes for S04, checked against the code), delete that file, then `node autobuild/ab.mjs takeover --lean`, `watchdog trig_01SqNs3QtvNKyvCMRJpXkKKG`, `start` (the step was already issued; no agent may be running).
- Between S04 and S05 the session merges `origin/main` (one conflict seen: the end of docs/DECISIONS.md, keep both, main's first), then `pnpm install`.
- `kpi:k2` misses its 100 s on this container: orders 327 and 402, written into S05.
- After S05: `ab.mjs finish`, then CHAIN.md step 6 with the differences of CHAIN_F.md (archive, draft pull request, "ready" to session_016RdqYhGuzd8qWTWriut11c). Delete this file at the archive step.
- Next command: `node autobuild/ab.mjs start`, then the loop of ORCHESTRATOR.md.
