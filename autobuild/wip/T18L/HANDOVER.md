# Track T18L: hand-over note (30 December 2026, 17:20 UTC)

18 of 26 steps are closed; T18LS08b is built (gate passed) and waits for its review gate. A shared whole run of
T18LS08b, T18LS14, T18LS15, T18LS18 and T18LS20 is under way (`t18l-checks.mjs verify` with five commits).

- `stack-on-343629aef6.patch.gz`: eight commits on 343629aef6: those five, T18LS21 with its links tests, T18LS26
  (documents; `TO FILL (T18LS25)` is filled after T18LS25). `gunzip -c ... | git am --3way`. Every one was reviewed by an
  agent that did not build it; the move and today's corrections of tests too (`autobuild/reports/T18Lstack.review.md`).
- `personal-tables-check.patch`: a reviewed repair of a check. `tools/checks` is protected inside a step: put it in at a pause.
- `helpers/`: the scripts of this session (a second PostgreSQL in a namespace of its own, the shared run, the gates) and the
  text that goes on top of each build report. They name folders of the container they were made in.

Rules in force: no `takeover` by the running session; `pause` before the last gate of a step, merge main, `resume`; main only
between two steps until chain A's repaired `ab.mjs` is named; nothing heavy beside a run (memory, connections).
Before landing: `platform/4174_retained_kinds.sql` holds main's list of that moment plus `ledgeraccounts`, under a number above
the highest in main. `commit_trailer` in the plan names an old session: correct it at the next replan.
