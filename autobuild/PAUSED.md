# TS7E is parked since 25 December 2026, 14:10 UTC

It waits only for the owner's answer to one question:

> Do you want the session to reset `autobuild/state.json` to its version in commit `1e8676ba1` and switch the build to the corrected plan?

Why: the gate that closed TS7ES01 issued TS7ES02a from the old plan in the same call, and `ab.mjs replan` refuses while a step is issued (docs/DECISIONS.md, TAB1). No builder was started for TS7ES02a. The session's permission check refused the reset, so only the owner can allow it. The chain session withdrew its own yes.

After a yes, in this order: `node autobuild/ab.mjs pause <reason>`; `git checkout 1e8676ba1 -- autobuild/state.json` (never by hand); `pause` again; `cp -r autobuild/handoff/TS7E/planfix/. autobuild/`; `node autobuild/ab.mjs replan`; check that TS7ES01 still stands as done; the lines in docs/DECISIONS.md (the notes' text and one on this exception); delete planfix/ and this file; a new hourly check-in and `watchdog <id>` (the one named in state.json is deleted); `resume`; `next`.
After a no: no build step is started from the old plan, whose briefs have known faults; ask the chain session.

Done: TS7ES01 (verify exit 0, gate, required review). `main` f91b68c12 merged, reviewed twice, full verify exit 0. Nothing is unpushed. More: autobuild/handoff/TS7E/HANDOVER.md.
On a new machine first: points 1 and 2 of that hand-over.

## State, 29 December 2026, 16:15 UTC (wins over what is above and in HANDOVER.md)

- Taken over by chain A (session_016VpDmoyR56qxuJvPdT16kR, branch claude/final-build-ts7e-a) and paused by the script. The takeover un-issued TS7ES02a; it is still the step in progress, so `replan` still refuses. The question stands on the board since today. The chain session wakes this session when it is answered; the check-in is off until then.
- Before the reset: compare `git show 1e8676ba1:autobuild/state.json` with the file of now. The old version names an older runner and check-in, so `node autobuild/ab.mjs takeover --lean` and `watchdog <id>` follow it. `ab.mjs start` or `next` before the reset would issue TS7ES02a from the old plan: do not run them.
- `origin/main` is NOT merged (this branch holds f91b68c12). Wait until TS7B (pull request 192) is in main, then merge main once. Read with `git merge-tree`: main 3e7bada16 alone conflicts in 25 files; TS7B's head 88cb73c41 in 48; TS7B with main in none. So one merge of a main that holds TS7B settles all of it. TS7B joined its region code with main's registry, queue and worker on its own: prefer its version, carry over TS7ES01 (migration 3120, the marks) and the repairs of merges 1 and 2 (autobuild/reports/TS7E-merge-main-*.md).
- After that merge: an independent review, one full `pnpm verify`, and the briefs of planfix/ compared with the code (they were checked against main 6dac108cf).
- This machine counts as fast (3,148 ms in the test of HANDOVER.md, point 2).
