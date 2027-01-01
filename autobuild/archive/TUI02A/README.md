# TUI02: the first part of the track, closed

The run of TUI02S01 to S10 and S13a to S13d, built by chains A and F. Its code is in `main` since a41261b5da (bundle 23, 1 January 2027), S13d's documents since 954aa3f539 (bundle 24). The second part (S11a, S12c, S16 to S19) was built by chain E; its run is in `autobuild/archive/TUI02`.

- `plan.json` and `state.json` are this branch's at its last gate (92f6aee125). They still show S11a to S19 as open: those were done on chain E's branch.
- **S13d's last gate** passed on 1 January 2027, 15:10 UTC, on the code of the first part alone, before `main` with the second part was merged in: its check `absent` asks that nothing of the second part is there. Its whole run is GitHub's 53147685588 (16 jobs, green at the first attempt), which tested this branch joined with main 5a021f0f7d.
- **`test:a11y` was red once in that gate** and green at the gate's own second try (91 tests, 535.5 s). Which test was red is not known: the gate keeps no output of a failed suite. GitHub's three browser jobs were green on the same code. Worth a look if `test:a11y` turns red elsewhere.
- Not met, as the report says: KU2d in part, and a whole `test:e2e` inside 2,400 s on one machine.
- `autobuild/steps/TUI02-CONDITION.md` stays where it is: comments in `packages/builder` name it by its path.
