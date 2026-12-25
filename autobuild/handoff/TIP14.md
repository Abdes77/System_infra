# Hand-over of track TIP14 (chain F), 25 December 2026, 05:00 UTC

- State: `node autobuild/ab.mjs status`. TIP14S01 to TIP14S03 are built and reviewed; S01 and S02 had a second, adversarial reading too (its two faults are repaired in S03).
- TIP14S04 is issued with corrected briefs. If no agent runs for it and its report is missing: `node autobuild/ab.mjs next` prints the action to start it. Partial work of a stopped agent stays in the tree; a new builder continues from it.
- Between S04 and S05 the session merges `origin/main` (one conflict seen: the end of docs/DECISIONS.md, keep both, main's first), then `pnpm install`.
- `kpi:k2` misses its 100 s on this container: orders 327 and 402, written into S05.
- After S05: `ab.mjs finish`, then CHAIN.md step 6 with the differences of CHAIN_F.md (archive, draft pull request, "ready" to session_016RdqYhGuzd8qWTWriut11c). Delete this file at the archive step.
- Next command: `node autobuild/ab.mjs start`, then the loop of ORCHESTRATOR.md.
