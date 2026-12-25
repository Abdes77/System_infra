# Hand-over of track TIP14 (chain F), 25 December 2026, 08:55 UTC

- TIP14S01 to TIP14S04 are built and reviewed. `main` 0f415bde3 is merged (the resolution of 8a8fd3a7b was reviewed independently; the second merge had one conflict, docs/DECISIONS.md, both sides kept).
- TIP14S05 (acceptance and documents) was restarted at about 09:35 UTC after two more tests. If no agent runs for it: `node autobuild/ab.mjs next`.
- The full test runs share the local test databases: no other tests from another checkout beside them.
- After S05: `ab.mjs finish`, then CHAIN.md step 6 with the differences of CHAIN_F.md (archive, draft pull request, "ready" to session_016RdqYhGuzd8qWTWriut11c). Delete this file at the archive step.
