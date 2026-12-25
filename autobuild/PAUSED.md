# TAB6 is parked (25 December 2026)

Parked at the chain session's request (order 904: its place goes to a track that can build now). The run is paused in autobuild/state.json with the reason "waits for TAB2/TAB3". No agent or program runs, no pull request is open yet (it is opened at closing), and the hourly check-in is deleted.

## What stands

- 7 of 17 steps are built, reviewed, gated and pushed: S01a, S03a, S04a, S02, S05a, S09a, S11 (milestone M1). Main 6dac108cf is merged.
- Full `pnpm verify` on the finished milestone, the fixes of the last review included (77461a45d): exit 0 in 3047 s, 114,961 tests passed, 63 skipped. After it only this file and the hand-over changed.
- Owed at the closing merge: `pnpm kpi:billing` (KB1 to KB3 on the merged code), `pnpm test:e2e`, KTB13 (built in S07).

## What TAB6S10 waits for

TAB2 and TAB3 in main, or both ready on their branches. `node autobuild/steps/tab6-needs.mjs remote` decides (exit 0 = met). On 25 December, about 13:42 UTC: TAB3S11, S12, S13, S14a and S14b todo; claude/final-build-tab3-e without main 6dac108cf or newer (8 code files conflict); TAB2-e and TAB3-e conflict in 19 code files.

## To go on

1. Read autobuild/steps/TAB6-session.md and autobuild/HANDOVER_TAB6.md. Create the hourly check-in again (minute 38; CHAIN.md, "A track session", 1).
2. In a new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `node autobuild/ab.mjs start`.
3. `node autobuild/steps/tab6-needs.mjs remote`. Exit 1: stay parked. Exit 0: delete this file, commit, `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next` (it names TAB6S10).
