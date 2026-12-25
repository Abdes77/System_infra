# Hand-over of track TUI06 (branch `claude/final-build-tui06`)

State of 25 December 2026, 02:20 UTC. `autobuild/state.json` is the truth of the loop; read it first (`node autobuild/ab.mjs status`).

- **Done, reviewed, pushed: 19 of 22 steps**, S01a to S15c. Main `fccd63fb6` is merged (`88e5643c4`).
- **In work: TUI06S15d** (the next user in the same browser). Built, gated and pushed (`e80e13077`). **Its review is owed**: started 02:18 UTC. A review that was cut off runs again whole (`node autobuild/ab.mjs next` prints it).
  The gate saw one of its new tests fail at random: `apps/client/test/oauth-accounts.test.tsx`, "does not send the browser of the next person ..." (1 of 6 runs alone). The fake's answer is probably not held until the user has changed. It must be repaired before S16: a red test there stops the full verify.
- **Next**: S16 (acceptance: one full verify of about 55 minutes, then the gate's suites, about 25 minutes), S17 (documents, with an independent review), then the closing.
- **The closing** (`autobuild/CHAIN.md` step 6 a to c, `CHAIN_C.md` differences 6 and 9): `ab.mjs finish`; archive to `autobuild/archive/TUI06/`, delete `autobuild/specs/TUI06/` and this folder; apply the lines of S17's report (14 rows of `UI_DEFERRED.md`, FINDINGS, OPEN_QUESTIONS D1, `FABLE_OWED.md` for S07); merge main only if it moved and is needed, with `merge-lost-lines.py <main> <merge base> HEAD` run in the merged tree; send "ready" to the chain session; then push nothing until it answers.
- **Menu entries are open**: `registerShellEntries` (TUI01) is not in main. The three entries stand in `autobuild/reports/TUI06S15b.md`.
- **No migration, no variable, no new feature key, nothing to deploy** by this track.
- `closing-notes.md` holds what the "ready" message must say (findings for others, readings, flaky tests). Check-in: scheduled task `trig_01FhgpWdUhHwoDhnSHDiDizK`, deleted only after "merged".
