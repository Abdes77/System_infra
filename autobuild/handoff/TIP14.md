# Hand-over of track TIP14 (chain F), 25 December 2026, 02:15 UTC

- Plan reviewed (autobuild/PLAN_REVIEW.md, and a second round). State: `node autobuild/ab.mjs status`.
- Done: TIP14S01 built and reviewed; a second reading found nothing to change (print does not ask `shown`: goes into the documents of S05). TIP14S02 built; its review is next.
- **Before TIP14S03 is started**: `python3 -I autobuild/handoff/TIP14-briefs.py` once (corrections of the briefs of S03 to S05 and of one S05 check, from a reading of `main` and the open branches), then, because the step is already issued, `node autobuild/ab.mjs takeover --lean`, `watchdog trig_01SqNs3QtvNKyvCMRJpXkKKG`, `start`. Not while an agent works.
- Between S04 and S05 the session merges `origin/main` (one conflict seen: the end of docs/DECISIONS.md, keep both, main's first), then `pnpm install`.
- `kpi:k2` misses its 100 s on this container: orders 327 and 402, written into S05.
- After S05: `ab.mjs finish`, then CHAIN.md step 6 with the differences of CHAIN_F.md (archive, draft pull request, "ready" to session_016RdqYhGuzd8qWTWriut11c). Delete this file and TIP14-briefs.py at the archive step.
- Next command: `node autobuild/ab.mjs start`, then the loop of ORCHESTRATOR.md.
