# Chain A: hand-over before its pause (written 05:34 UTC, 24 December 2026)

The owner's 80 % rule is due at about 08:30 UTC; chain A is then away until Tuesday 29 December 16:00 UTC. Every track pushes, writes its hand-over and parks. The table was written again at 08:35 UTC; the details per track are in the last section and in the hand-over on each branch.

A track is continued on a copy of its branch by its own session's rules: `node autobuild/ab.mjs takeover`, then carry on. Order for whoever takes over: the screens first (TUI01 part A before all others: TUI02, TUI04, TUI10 wait for it), then tracks nearly finished, then the rest.

| Track | Branch | Head | Steps done | Next step |
| --- | --- | --- | --- | --- |
| TUI01 | claude/final-build-tui01 | d67d88710 | 4 of 9 | TUI01S05 (todo) The buttons of a page, the main one above the bottom bar on the phone, |
| TUI02 | claude/final-build-tui02 | 42590f3c7 | 5 of 26 | TUI02S04a (todo)  |
| TUI04 | claude/final-build-tui04 | 8ce110329 | 3 of 22 | TUI04S03 (todo) Inputs: formulas, texts with placeholders, author texts |
| TUI10 | claude/final-build-tui10 | 39119680a | 5 of 20 | TUI10S06 (todo) Document block: the safe preview frame, record search and Download PDF |
| TUI16 | claude/final-build-tui16 | 40166ccaa | 3 of 17 | TUI16S01 (todo)  |
| TPO9 | claude/final-build-tpo9 | 15099cef5 | 12 of 14 | TPO9S09 (todo) Measuring |
| TPO10 | claude/final-build-tpo10 | d343c16fc | 3 of 15 | TPO10S03 (todo) Errors |
| TSI1-A | claude/final-build-tsi1-a | e55695406 | 4 of 16 | TSI1S06 (todo) Picking a version, and the record of what it did |
| TAB2 | claude/final-build-tab2 | a1d5588d9 | 26 of 27 | TAB2S12 (todo) Acceptance and documents |
| TAB3 | claude/final-build-tab3 | 3a404fee0 | 15 of 23 | TAB3S10a (todo) Staff procedures: modes, limits, start with confirmation, decide, undo |
| TWS5 | claude/final-build-tws5 | f172136d3 | 15 of 17 | TWS5S15 (todo) Acceptance of the track |
| TWS9 | claude/final-build-tws9 | 729bacfda | 19 of 22 | TWS9S10 (todo) Acceptance: the full runs and the readings |
| TWS18 | claude/final-build-tws18 | 18d94bb5c | 16 of 25 | TWS18S07 (todo)  |
| T20B | claude/final-build-t20b | fb4b23306 | see log | - |
| TINB4 | claude/final-build-tinb4 | bdc306594 | 14 of 18 | TINB4S09 (todo) Hardening: attack cases, permission matrix, independent whole-track re |
| TAS3 | claude/final-build-tas3 | d315e048d | 9 of 12 | TAS3S08 (todo) Harden, and the independent review of the track (before its gate: SPEC |
| TAS5 | claude/final-build-tas5 | 752ef0414 | 11 of 29 | TAS5S02 (blocked)  |
| TAS8 | claude/final-build-tas8 | 5904eda86 | 15 of 29 | TAS8S02 (blocked)  |
| TS6B | claude/final-build-ts6b | 27a9b7a0b | 16 of 20 | TS6BS14 (todo) Repairs of the independent security review |
| TS6C | claude/final-build-ts6c | dd8ffdab6 | see log | - |
| TS6D | claude/final-build-ts6d | c674e675f | 17 of 35 | TS6DS09 (todo) Hooks, and moves to another region |
| TS7B | claude/final-build-ts7b | b0c04a8bf | see log | - |
| TS9B | claude/final-build-ts9b | 6cd198a34 | see log | - |
| TS10B | claude/final-build-ts10b | b09468ae8 | 15 of 43 | TS10BS06 (todo)  |
| TVSP2-B-A | claude/final-build-tvsp2-b-a | 486ce89d9 | see log | - |
| TS7C | claude/final-build-ts7c | 997e97f15 | 9 of 21 | TS7CS02 (todo)  |
| TEVL2 | claude/final-build-tevl2 | 435fd94de | 7 of 11 | TEVL2S06 (todo) Needs TINB4 in main: the lead assessment in the bot port |
| TS9C | claude/final-build-ts9c | 16d96f87a | 2 of 14 | TS9CS02 (todo) TS9B merged: the later briefs against the merged code |
| TS6E | claude/final-build-ts6e | 29b213dee | 2 of 15 | TS6ES03 (todo) After the merge: the contract of a record written back, and its histor |
| TS10S | claude/final-build-ts10s | e26b078ff | 3 of 8 | TS10SS04 (todo) After TS10A is in main: the store on the two platform tables |

"see log": the run is archived (its track is finished or closing).

Ready, finished tracks that only chain A lands, after 29 December 16:00 UTC (order 278): 185 (T13B), 180 (T11F), 192 (TS7B), 196 (TVSP2), 187 (TAB1, see below). In main since the morning: 182, 186, 188, 193, 199 (TS9B, T20B): TS9C can go on.

Waiting for something: TS7C (TS6B), TEVL2 (TINB4), TS9C (TS9B), TS6E (TS6B, TS6D), TS10S (TS10B). TINB4's three screens wait for TUI17 and TUI01.

## The keeper's list while chain A is away (chain C keeps main and CI, order 262)

Next in this order; every line has its details in `autobuild/FINDINGS.md`:

0. **The time of `kpi:k1` first of all**: the acceptance suite stops it at 240 s; on 24 December it took 184 to 354 s depending on the container (TWS9: stopped twice, then 229.7 s alone; TS9B 308 s; T13B 285 s). It keeps finished tracks from closing. By cause, no limit raised: split it over more processes, share the world between files, measure per file.
1. **Connector sign-in** (orders 229, 230, TADH-F8; after 184 is in main; Fable review; before any customer signs in with a real vendor): an expired secret of ours must not fail every customer's connection for good; granted scopes compared with the asked ones; `google_calendar` without `revokeUrl`.
2. **Stripe decimals in the staff's service credits** (order 224 point 2; the shared table `stripe-decimals.ts` once it is in main).
3. **K1**: a reading in which every table is empty on both sides still passes; five isolation files compare with readers of their own (Fable review of batch 5).
4. **KINB1** red on main alone ("still busy after 200 passes"), `kpi:k1:selftest` over its 300 s (a file list for the leak `policy`), the acceptance budget exactly full (12,600 s).
5. **The isolation world books the next half hour** (red when a run crosses :00 or :30); `staff-roles` over 30 s; no type check reads the server's tests.

In main or named as open: the guard of protected files (`ab.mjs`) and the guard of `fingerprint` are in pull request 188 with the repair of main's red sign-in test. Conditions that hold until their repair is in main: `sites.core` off (tenant migrations 3811 to 3814 together), `experiments.core` off (until TAB2), `intake.documents` off, no hosted release before `OPS_S3_BUCKET` exists once 180 is in main.

## Parked sessions of chain A and their check-ins (off; chain A wakes them)

- TS6B: 16 of 20, head 27a9b7a0b, `autobuild/PAUSED.md` on its branch; next: merge TS7B's final head, J1, J2, security review. Check-in trig_01DHzjKz47Lsx5ZoVEHij217.
- From before: TS6E trig_01AozvSjZANirf5wDkNirsFF, TEVL2 trig_01X7Pcrq8NYyPg3vNEz6fmCG, TS9C trig_01NnR5sMWMT3sFvqNJuQWqG4, TS10S trig_01NqEhyzXe5FXzjEgiPLaBp1.
- TAS5: 11 of 20, head 752ef0414, `autobuild/RUN.md`; next: merge main, then TAS5S11r. Check-in trig_01WNx1yjAFd5Son71rAPSeqK.
- TPO9: 12 of 14, head 273a4355e, `autobuild/handoff/TPO9.md`; next: S09, S10, closing (main not merged). TPO11 and TPO12 can start from 273a4355e (merge it into a branch from main, remove TPO9's run files).
- TAS3: 9 of 12, S08 built but NOT reviewed (Fable), head d315e048d, `autobuild/RUN.md`; then S09, S10, main (about 23 conflicts). Check-in trig_016aN2F9ndvW7GfLZcbcxY1W.
- TVSP2: pull request 196, 13 of 15; the run lies in `autobuild/archive/TVSP2/`; chain A lands it itself on 29 December (only when its planted leak was shown red); then steps 08 and 09.
- TWS18: 16 of 22, head 18d94bb5c, `autobuild/HANDOVER.md`; next TWS18S13c (cost of the door's statements, one longer reading of KWS9 (e)); lands only after TWS7.
- TPO10: 3 of 15, `autobuild/reports/TPO10.handover.md`; next TPO10S03. Check-in trig_01KaNWyasLKPdh3Pwvo9nxcx.
- TUI04: 4 of 23 closed, head 39e22cfb6, `autobuild/handoff/TUI04.md`; next S01b, half built as the wip commit 08c69182c (rights on the template-upgrade path, packages/server-admin/src/config/upgrade-check.ts): no `workflows.*` key goes on before it is closed.
- TAB2: 26 of 27, head a1d5588d9 (TAB1's head merged, no full verify on it yet), `autobuild/HANDOVER_TAB2.md`; next TAB2S12, closing.
- T13B: ready, pull request 185, pushed merge 840058bc9 (main 3dc414200), traps in `autobuild/archive/T13B/HANDOVER.md`.
- T20B: ready, pull request 195, 5e9ee3628 (main cc4631227), deploy: nothing; before a tenant opens a portal to real customers the two editor warnings T20B-F19 and F20 must exist.
- TS7B: 21 of 21, READY, pull request 192, head b0c04a8bf (main cc4631227); condition: GitHub green on it; at its next merge of main `packages/server/src/auth/instance.ts` is read by an independent reviewer (git joined both sides there). TS6B joins on this head. Before the release: the query of HUMAN_TODO 9.TS7B-4. Before North America: TS7B-F2 and F4.
- TS9B: 19 of 19, in pull request 199. `totals.rollups` stays off until the online step 0250_records_split is finished. TS9C: its spec's KT1 and KT2 are TS9B-KT1 and TS9B-KT2.
- T20B: in pull request 199 with its last commit fb4b23306.
- TVSP2: the planted leak was shown red with its undo blocks (187, 2 and 12 cases); K1 0 of 3,384, K2 100 % on 486ce89d9.
- TUI10: 6 of 21 closed, head ad5cd9e64, `autobuild/handoff/TUI10.md`; next S06a (order 306), a draft in `autobuild/handoff/TUI10S06a.wip.patch`.
- TS10B: 15 of 41, `autobuild/RUN.md`; before TS10BS14 merge main and correct the plan of TS10BS15 (an index on left(f, 200) or a numeric column is never used under row security; md5(f) is). Check-in trig_01XGAMALkeciT2pgLJJo4RUY.
- TUI01: part A 4 of 9, head 7c5d249eb, main f1fd90d20 merged (84,218 passed) but that merge is NOT reviewed (its permissions code first); `autobuild/handoff/TUI01/HANDOVER.md`; next: that review, order 311 into S05, S05. TUI02, TUI04, TUI10 wait for part A.
- TWS9: 19 of 22, head 729bacfda, `autobuild/handoff/TWS9.md`; S18 reviewed, its repairs are in a commit marked wip, the review's gate did not pass (`kpi:k1` stopped at 240 s, no case failed); next: that gate, S10, S10b, closing.
- TS6C: 17 of 17 built and reviewed, head dd8ffdab6 (main 3dc414200), `autobuild/PAUSED.md`; left: merge main, verify, `test:e2e` (never run on this branch), touched KPIs, pull request. Deploy: platform 3020 to 3023, additive.
- TAB3: 15 of 23, head 3a404fee0, `autobuild/steps/TAB3-handover.md`; first a repair step: the platform tick 2,457 ms of 2,000 with its watch, one round of the watch 6 minutes of 5. Its red full verify (prune-test-tenants, 120 s) is main's fault repaired in 188: merge main, do not search.
- TUI02: 5 of 25 closed, TUI02S04b built and NOT reviewed (bb608ad6e), head 42590f3c7, `autobuild/handover/README.md`; main not merged (measure the first load right after the merge).
- TSI1: 4 of 16 closed, S06 built, gated and NOT reviewed, branch claude/final-build-tsi1-a, head e55695406, `autobuild/handoff/TSI1.md`; next: that review, then S08. Check-in trig_019QS6XVwMWvhkh9p3WTEVso.
- TS6D: 17 of 35, all reviewed, head c674e675f, `autobuild/handoff/TS6D.md`; next TS6DS07d; main not merged.
- TUI16: 3 of 16 closed, S04 half built (2 tests red) as `autobuild/wip/TUI16S04.patch`, head 40166ccaa, `autobuild/HANDOVER.md`; the reviewer of S04 judges the added import in packages/blocks/test/standard.test.ts.
- TAS8: 15 of 17 closed; TAS8S11r (review of the whole track, eight repairs) is only a patch, `autobuild/failed/TAS8S11r.wip.patch`, neither gated nor reviewed; `autobuild/failed/TAS8-HANDOVER.md`. Its findings F-38 to F-45 collide with main (F-38 is TAS9's): renumber. TAS5 also names clause 5.7 of permissions.md: it takes the next free number.
- TWS5: 15 of 17, head f172136d3, `autobuild/wip/TWS5S15.md`; next S15 (acceptance: only the full verify is missing; `kpi:k1` and `kpi:k2` are stopped on time in `accept:run`, 337 and 100 s when run directly), S16, closing. For TWS11 (chain D): row TWS5-TWS5S14a-2 in its FINDINGS.
- TINB4: 14 of 18 closed, S08d built and NOT proven as `autobuild/wip/TINB4S08d.patch`, head bdc306594, `autobuild/PAUSED.md`.
- TAB1: 18 of 18, pull request 187, and merged with TS9B on `claude/bundle-6-a` (e2bae3552, pushed; 14 conflicts, K1 0 leaks of 3,492, tests by file green). To settle first: its `tools/accept/suites.json` moves time to `kpi:k1` (240 to 360 s) and `kpi:k1:selftest` (300 to 580 s) from other suites. That is written with its measurements in docs/DECISIONS.md (TAB1S10) and follows CHAIN.md, "Room in the acceptance time budget" (the caps stay); TS7B (360 s) and TS6C (465 s) did the same. But the standing word is that no limit of a gate is raised, so chain A makes `kpi:k1` faster by cause first (item 0 above) and then lands them with main's 240 and 300 s; if that cannot be done, the owner decides. Then an independent review (stronger model) of the merge, `packages/server-admin/src/tenant-access.ts` above all, main, GitHub.
- TS7B: GitHub green on b0c04a8bf (08:15 UTC); check-in trig_01T88bUZ62KCQbLyocXMRxro off; hand-over `autobuild/archive/TS7B/HANDOVER.md`.
- TUI10 also takes order 306 (rows for calendar, list, detail and form in setting-ties.ts), TUI01 order 311 (a wide block beside the open sidebar at 768 px scrolls the page sideways: app-shell.tsx near line 568).
