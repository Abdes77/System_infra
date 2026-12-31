# The second full verify of TBLK1S07 (30 December 2026, 11:30 to 13:27 UTC): red, read by the track session

Commit 9224b39fc2 (main c504fa1d67 merged), 21 of 162,688 tests failed in four files, exit 1 in 7,052 s. The five of the first run are green. None of the four files is of this track; three ran out of 5 s on a slow machine (one of them pulls 17 cases down with it), one met a row another test left behind. All four files pass alone. Figures: `autobuild/FINDINGS.md`, TBLK1-F4. The step still needs a whole green run: main is merged again and GitHub runs it.
