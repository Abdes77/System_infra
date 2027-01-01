STATUS: BLOCKED

# TS6DS15: not started

No command of the brief was run. The step records the acceptance of the finished code, and the code is not finished:

- main 20ffb91152 (track TS6B) and 07ecfa14fa are not in this tree. The pull request conflicts with main, so GitHub gives it no run.
- The independent reading of that merge asks for more before the track's end: an end for a move whose database is lost, and a switch that trusts no target that came back from a backup (TS6D-F5). It is written and read on the local branch ts6d-joined (458bb2ad80), and not run yet. It changes `packages/`, which this step protects.

Wanted: a step before this one that brings both in, with its own independent review (TS6DS14L), and this acceptance after it.
