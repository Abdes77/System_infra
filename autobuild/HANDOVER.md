# Hand-over of track TIP9

Where the track stands is in `autobuild/state.json`; this file says only what is not there.

- Next command after any stop: `node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`; at the end CHAIN.md step 6 with the differences of CHAIN_F.md (chain session `session_016RdqYhGuzd8qWTWriut11c`). Check-in: `trig_01WWUYRLLoLHGaHu6gUYDNxW`, minute 18.
- A full `pnpm verify` takes 48 to 50 minutes in this container: start it in the background with no shorter limit than two hours, its log and exit code in a file.
- The local test cluster runs with fsync, synchronous_commit and full_page_writes off and shared_buffers 512 MB (this container only). `erp_test` was rebuilt on 25 December 01:00 UTC.
- To change the brief of a later step: `ab.mjs pause`, `gate`, edit, `replan`, `resume`, `next`; the briefs are guarded while a step is issued.
- Closing: S08's brief holds the lines for TIP2, TIP3, TIP7 and chains A, C and D; the "ready" message passes them on.
- 25 December 2026, 12:35 UTC: every building step is built and reviewed; main 1a94b9df1 is merged; S08 (acceptance, documents) is next, then the closing. No Fable anywhere in this track (orders 871, 874, 877).
