Work of track TUI05 built ahead, kept here so that it is not lost with a container. Not gated.
`<step>.patch`: the step's own commits in order (built, then each review), for `git am -3` on this branch after the steps before it;
`<step>.open.patch`: what lay uncommitted on top of them (an agent was at work), for `git apply -3`. The order and state: autobuild/handoff/TUI05/HANDOVER.md.
`proof/`: the shared full verify of S01, S04, S06, S03 (order 159); before a gate copy as `.tmp/<step>-{tree.json,verify.log,vitest.json}` (log and vitest are the same for all four).
`tools.tar.gz`: the scripts and notes of the session. The folder goes before the track closes.
