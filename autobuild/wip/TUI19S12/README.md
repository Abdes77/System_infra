WIP, not reviewed, not gated (snapshot of 29 December 2026, 13:37 UTC, step TUI19S12; its full verify was still running).
Only needed when the session's container is lost: `git apply autobuild/wip/TUI19S12/TUI19S12.patch` on this commit, then gate and review S12 as usual (a new session: takeover, watchdog, start).
`briefs/`: the corrected briefs of S13a to S16 for main 5067f0a71 and plan-changes.md. They replace those of `autobuild/steps/` between S12 and S13a (then validate, commit). The narrower floor check proposed for S15 is refused.
This folder goes away with the commit that closes S12.
