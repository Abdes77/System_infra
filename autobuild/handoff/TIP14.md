# Hand-over of track TIP14 (chain F), 25 December 2026, 11:30 UTC

- TIP14S01 to TIP14S04 are built and reviewed. The acceptance step TIP14S05 was red twice in `test:e2e` (this track's browser test left a company on acme); everything else was green. It is replaced by TIP14S05a (the repair) and TIP14S05b (acceptance and documents again); the documents of the first run are in autobuild/failed/TIP14S05.patch.
- Between S05a and S05b the session merges `origin/main` (f91b68c12 or later; conflict only in docs/DECISIONS.md: both sides, main's first), then `pnpm install`, then `node autobuild/ab.mjs takeover --lean`, `watchdog trig_01SqNs3QtvNKyvCMRJpXkKKG`, `start`.
- For the pull request (design part 52, A48-52-2): the place `deal` cannot be added as written; the check `no-crm-code` refuses the word in packages/*/src. TSAL2 needs a neutral word and then changes the node of `deal_detail`, on the place `sale` today.
- The full test runs share the local test databases: no other tests from another checkout beside them.
- After S05b: `ab.mjs finish`, then CHAIN.md step 6 with the differences of CHAIN_F.md (archive, draft pull request, "ready" to session_016RdqYhGuzd8qWTWriut11c). Delete this file at the archive step.
