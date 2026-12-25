# TS7E is parked since 25 December 2026, 14:10 UTC

It waits only for the owner's answer to one question:

> Do you want the session to reset `autobuild/state.json` to its version in commit `1e8676ba1` and switch the build to the corrected plan?

Why: the gate that closed TS7ES01 issued TS7ES02a from the old plan in the same call, and `ab.mjs replan` refuses while a step is issued (docs/DECISIONS.md, TAB1). No builder was started for TS7ES02a. The session's permission check refused the reset, so only the owner can allow it. The chain session withdrew its own yes.

After a yes, in this order: `node autobuild/ab.mjs pause <reason>`; `git checkout 1e8676ba1 -- autobuild/state.json` (never by hand); `pause` again; `cp -r autobuild/handoff/TS7E/planfix/. autobuild/`; `node autobuild/ab.mjs replan`; check that TS7ES01 still stands as done; the lines in docs/DECISIONS.md (the notes' text and one on this exception); delete planfix/ and this file; a new hourly check-in and `watchdog <id>` (the one named in state.json is deleted); `resume`; `next`.
After a no: no build step is started from the old plan, whose briefs have known faults; ask the chain session.

Done: TS7ES01 (verify exit 0, gate, required review). `main` f91b68c12 merged, reviewed twice, full verify exit 0. Nothing is unpushed. More: autobuild/handoff/TS7E/HANDOVER.md.
On a new machine first: points 1 and 2 of that hand-over.
