# TAS8: hand-over (chain F, 25 December 2026, 10:40 UTC)

**12:00 UTC and later: all 17 steps are done and reviewed; the track is in its closing (`CHAIN.md` step 6). The run is in `autobuild/archive/TAS8/`.** What follows is the state before that.

Branch `claude/final-build-tas8-f`; check-in trig_01YVza2RqCD1yYZyfhfKqSNb (minute 4). 16 of 17 steps done.

- TAS8S11r is done and reviewed on Fable (cac16ad20); TAS1 was told. `main` 6dac108cf is merged after it (`autobuild/reports/TAS8-merge-main-3.md`).
- Next: TAS8S12r (`node autobuild/ab.mjs start`, then its builder, its gate, its review), then closing: `CHAIN.md` step 6, `CHAIN_F.md` difference 10.
- After a stop: `node autobuild/ab.mjs takeover --lean` if the session is a new one, else `start`.
