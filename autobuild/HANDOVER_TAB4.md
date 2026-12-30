# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure (list 3 for the merge of TAB3, list 11 for the full verify); autobuild/state.json is where the run is.
Session: session_016VpDmmFMCcnsgrqUf5fiMG (chain A, since 29 December 2026), branch claude/final-build-tab4-a, a copy of claude/final-build-tab4. Check-in: trig_015YFeWLcoCLxPMzCBi2gGwL, minute 57, switched off while the track waits.

**Paused on 30 December 2026: only steps that wait for TAB3 are left.** 14 of 24 steps are done, each built, fully verified before its review, and reviewed; the reviewers' small repairs after that ran the gate's tests and typecheck, lint and check, not another full verify. The next full verify (TAB4M3) covers them.

- `main` at 6e466b920 (TAB2 closed in it) is in and proven by TAB4M2. Newer `main` is not in.
- TAB3 is built on claude/final-build-tab3-e-f-a. At 20ec365e1, `t4 condition TAB3` said: "may not be merged yet: TAB3S14a is todo"; S14, S14b, S15 and S16 were open too.
- Next: `git fetch -q origin`; `t4 condition TAB3`. It holds: TAB4-session.md list 3 from point 2, then TAB4M3, S04a, S04b, S05c, S07b (required review, list 5), S07c, S08a, S08b, S09a, S09b, then the closing (list 10). Count the two merge numbers of list 3 anew: `main` and TAB3 have both moved on.
- `pnpm test:e2e` has not been run on this branch yet; the closing does it.
- Tell others nothing yet. Said before: TAB5, TAB6, TWS6 know the changed `Proposer`, `facts` and `amounts` (order 610). New since: `Proposer.past`, described under "For later steps" in autobuild/reports/TAB4S03d.md.
