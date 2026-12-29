# Hand-over of track TAB4

For whoever continues: autobuild/steps/TAB4-session.md is the procedure (list 11 for the full verify); autobuild/state.json is where the run is.
Session: session_016VpDmmFMCcnsgrqUf5fiMG (chain A, since 29 December 2026), branch claude/final-build-tab4-a, a copy of claude/final-build-tab4. Check-in: trig_015YFeWLcoCLxPMzCBi2gGwL, minute 57.

- `main` at 6e466b920 (TAB2 closed in it) is merged and proven by TAB4M2: full verify exit 0, reviewed. Reports: autobuild/reports/TAB4-merge-TAB2.md, TAB4-merge-main-1.md, TAB4M2.md.
- Next: TAB4S06a (sonnet: list 2), S06b, S03c, S03d. Then the merge of TAB3 (list 3). TAB3 is built beside us on claude/final-build-tab3-e-f-a; `t4 condition TAB3` says when it may be merged. If only steps that wait for TAB3 are left: pause, push, tell the chain session (`@parent`), stop.
- Tell others nothing yet. Said before: TAB5, TAB6, TWS6 know the changed `Proposer`, `facts` and `amounts` (order 610); chain E's conditions (orders 569, 632) are in TAB4S03d.md.
