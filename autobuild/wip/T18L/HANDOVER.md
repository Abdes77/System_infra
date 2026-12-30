# Track T18L: hand-over note (30 December 2026)

18 of 26 steps are closed. `steps-left.patch.gz` holds the finished work of the others, one commit each, on 6b88b7f83b:
T18LS08b, T18LS14, T18LS15, T18LS18, T18LS20 (these five change no file twice outside autobuild/ and docs/: one shared
whole run, `verify` with five commits in autobuild/steps/t18l-checks.mjs), T18LS21 with its links tests (a run of its own),
T18LS26 (documents; the tokens `TO FILL (T18LS25)` are filled after T18LS25). `gunzip -c steps-left.patch.gz | git am`.

Each was reviewed by an agent that did not build it. Not done for any of them: the heavy commands of the gate on this code
and the whole run. The build reports therefore say BLOCKED; after a green `beside` their first line becomes DONE.

Order: (1) the merge of main at 2f26226093, when its review is in; (2) the shared run on the T18LS20 commit; (3) build and
review gate of each of the five; (4) T18LS21; (5) T18LS25, the acceptance; (6) T18LS26; (7) close. No `takeover` by the
running session: `pause`, merge, `resume` between two steps. This folder goes away at the close.
