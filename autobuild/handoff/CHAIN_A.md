# Chain A: hand-over before its pause (draft of 05:34 UTC, 24 December 2026)

The owner's 80 % rule is due at about 08:30 UTC; chain A is then away until Tuesday 29 December 16:00 UTC. Every track pushes, writes its hand-over and parks. This list is written again at the pause.

A track is continued on a copy of its branch by its own session's rules: `node autobuild/ab.mjs takeover`, then carry on. Order for whoever takes over: the screens first (TUI01 part A before all others: TUI02, TUI04, TUI10 wait for it), then tracks nearly finished, then the rest.

| Track | Branch | Head | Steps done | Next step |
| --- | --- | --- | --- | --- |
| TUI01 | claude/final-build-tui01 | 8dee68c5a | 3 of 9 | TUI01S04 (todo) The client draws the server's entries: user menu, Settings page, page  |
| TUI02 | claude/final-build-tui02 | 719b7f094 | 3 of 25 | TUI02S03 (todo) The condition editor: one component for roles, workflows and rules |
| TUI04 | claude/final-build-tui04 | 0ce36209f | 2 of 22 | TUI04S02b (todo) The page of one workflow: frame, drawer, check and problem texts |
| TUI10 | claude/final-build-tui10 | ac2fe9042 | 4 of 20 | TUI10S05 (todo) Hooks: files without printing, e-mail preview, start of a period, buil |
| TUI16 | claude/final-build-tui16 | 95f10a2c8 | 1 of 17 | TUI16S01 (todo)  |
| TPO9 | claude/final-build-tpo9 | 9655b85e2 | 8 of 13 | TPO9S07 (todo) Slots |
| TPO10 | claude/final-build-tpo10 | 4e34554ae | see log | - |
| TSI1-A | claude/final-build-tsi1-a | 13d6d67a6 | 4 of 16 | TSI1S06 (todo) Picking a version, and the record of what it did |
| TAB2 | claude/final-build-tab2 | 78b6f32bc | 25 of 26 | TAB2S12 (todo) Acceptance and documents |
| TAB3 | claude/final-build-tab3 | e6cf82b2d | 14 of 23 | TAB3S09b (todo) The watch of a tenant's tests in the hourly job, and a watched winner  |
| TWS5 | claude/final-build-tws5 | 65cad9f0f | 14 of 16 | TWS5S15 (todo) Acceptance of the track |
| TWS9 | claude/final-build-tws9 | 85f8906a9 | 19 of 21 | TWS9S10 (todo) Acceptance: the full runs and the readings |
| TWS18 | claude/final-build-tws18 | 6db7b1225 | 16 of 23 | TWS18S07 (todo)  |
| T20B | claude/final-build-t20b | e0448dc72 | 13 of 19 | T20BS04 (todo)  |
| TINB4 | claude/final-build-tinb4 | 219a8b60f | 14 of 17 | TINB4S09 (todo) Hardening: attack cases, permission matrix, independent whole-track re |
| TAS3 | claude/final-build-tas3 | 7bf7a3090 | 9 of 12 | TAS3S08 (todo) Harden, and the independent review of the track (before its gate: SPEC |
| TAS5 | claude/final-build-tas5 | 7d536939c | 10 of 29 | TAS5S02 (blocked)  |
| TAS8 | claude/final-build-tas8 | 826cfceab | 15 of 29 | TAS8S02 (blocked)  |
| TS6B | claude/final-build-ts6b | c69c29a01 | 15 of 20 | TS6BS13 (todo) Staff procedures databases.list and databases.update |
| TS6C | claude/final-build-ts6c | 804d8a353 | 15 of 18 | TS6CS14 (todo)  |
| TS6D | claude/final-build-ts6d | 8a5c4d3fb | 15 of 35 | TS6DS07b (todo) The window, the verification and the switch |
| TS7B | claude/final-build-ts7b | 7b0436499 | 20 of 23 | TS7BS19 (todo) Documents of track TS7B, added lines only |
| TS9B | claude/final-build-ts9b | 5e2765441 | see log | - |
| TS10B | claude/final-build-ts10b | 6c11d6e83 | 13 of 42 | TS10BS06 (todo)  |
| TVSP2-B-A | claude/final-build-tvsp2-b-a | d3375a3e6 | 13 of 16 | TVSP2S08 (todo) Acceptance: three verify runs on a clean database (run 1 cold), split  |
| TS7C | claude/final-build-ts7c | 997e97f15 | 9 of 21 | TS7CS02 (todo)  |
| TEVL2 | claude/final-build-tevl2 | 435fd94de | 7 of 11 | TEVL2S06 (todo) Needs TINB4 in main: the lead assessment in the bot port |
| TS9C | claude/final-build-ts9c | 16d96f87a | 2 of 14 | TS9CS02 (todo) TS9B merged: the later briefs against the merged code |
| TS6E | claude/final-build-ts6e | 29b213dee | 2 of 15 | TS6ES03 (todo) After the merge: the contract of a record written back, and its histor |
| TS10S | claude/final-build-ts10s | e26b078ff | 3 of 8 | TS10SS04 (todo) After TS10A is in main: the store on the two platform tables |

"see log": the run is archived or not planned yet. TPO10: started 05:27 UTC, no plan yet. TS9B: closing.

Ready (nobody else lands them, orders 36 and the coordinator, 24 December): 182 (design of part 48), 185 (T13B, its merge of main is local only), 180 (T11F), 186 (repairs 4), 187 (TAB1). Being built: repairs 5, `claude/final-build-repairs-6-a` (local until reviewed).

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
- TUI04: 3 of 22 closed, S03 built and NOT reviewed (f7b2116d9), head 8ce110329, `autobuild/handoff/TUI04.md`; also open: f8da3a179 (rights, by S01's reviewer) has no independent review. Check-in trig_01SL9F8wnUjjzdjaFN2cjiJo.
- TAB2: 26 of 27, head a1d5588d9 (TAB1's head merged, no full verify on it yet), `autobuild/HANDOVER_TAB2.md`; next TAB2S12, closing.
- T13B: ready, pull request 185, pushed merge 840058bc9 (main 3dc414200), traps in `autobuild/archive/T13B/HANDOVER.md`.
- T20B: ready, pull request 195, 5e9ee3628 (main cc4631227), deploy: nothing; before a tenant opens a portal to real customers the two editor warnings T20B-F19 and F20 must exist.
- TS7B: 21 of 21, READY, pull request 192, head b0c04a8bf (main cc4631227); condition: GitHub green on it; at its next merge of main `packages/server/src/auth/instance.ts` is read by an independent reviewer (git joined both sides there). TS6B joins on this head. Before the release: the query of HUMAN_TODO 9.TS7B-4. Before North America: TS7B-F2 and F4.
- TS9B: 19 of 19, in pull request 199. `totals.rollups` stays off until the online step 0250_records_split is finished. TS9C: its spec's KT1 and KT2 are TS9B-KT1 and TS9B-KT2.
- T20B: in pull request 199 with its last commit fb4b23306.
- TVSP2: the planted leak was shown red with its undo blocks (187, 2 and 12 cases); K1 0 of 3,384, K2 100 % on 486ce89d9.
- TUI10: 5 of 20 closed, S06 built and NOT reviewed, head 39119680a, `autobuild/handoff/TUI10.md`.
- TS10B: 15 of 41, `autobuild/RUN.md`; before TS10BS14 merge main and correct the plan of TS10BS15 (an index on left(f, 200) or a numeric column is never used under row security; md5(f) is). Check-in trig_01XGAMALkeciT2pgLJJo4RUY.
- TUI01: part A 4 of 9, head d67d8871, `autobuild/handoff/TUI01/HANDOVER.md`; next: merge main (about ten conflicts, two in permissions code: reviewed), then S05. TUI02, TUI04, TUI10 wait for part A.
- TWS9: 19 of 22, head 729bacfda, `autobuild/handoff/TWS9.md`; S18 reviewed, its repairs are in a commit marked wip, the review's gate did not pass (`kpi:k1` stopped at 240 s, no case failed); next: that gate, S10, S10b, closing.
- TS6C: 17 of 17 built and reviewed, head dd8ffdab6 (main 3dc414200), `autobuild/PAUSED.md`; left: merge main, verify, `test:e2e` (never run on this branch), touched KPIs, pull request. Deploy: platform 3020 to 3023, additive.
- TAB3: 15 of 23, head 3a404fee0, `autobuild/steps/TAB3-handover.md`; first a repair step: the platform tick 2,457 ms of 2,000 with its watch, one round of the watch 6 minutes of 5. Its red full verify (prune-test-tenants, 120 s) is main's fault repaired in 188: merge main, do not search.
- TUI02: 5 of 25 closed, TUI02S04b built and NOT reviewed (bb608ad6e), head 42590f3c7, `autobuild/handover/README.md`; main not merged (measure the first load right after the merge).
- TSI1: 4 of 16 closed, S06 built, gated and NOT reviewed, branch claude/final-build-tsi1-a, head e55695406, `autobuild/handoff/TSI1.md`; next: that review, then S08. Check-in trig_019QS6XVwMWvhkh9p3WTEVso.
- TS6D: 17 of 35, all reviewed, head c674e675f, `autobuild/handoff/TS6D.md`; next TS6DS07d; main not merged.
- TUI16: 3 of 16 closed, S04 half built (2 tests red) as `autobuild/wip/TUI16S04.patch`, head 40166ccaa, `autobuild/HANDOVER.md`; the reviewer of S04 judges the added import in packages/blocks/test/standard.test.ts.
- TAS8: 15 of 17 closed; TAS8S11r (review of the whole track, eight repairs) is only a patch, `autobuild/failed/TAS8S11r.wip.patch`, neither gated nor reviewed; `autobuild/failed/TAS8-HANDOVER.md`. Its findings F-38 to F-45 collide with main (F-38 is TAS9's): renumber. TAS5 also names clause 5.7 of permissions.md: it takes the next free number.
- TWS5: 15 of 17; next its acceptance.
- TINB4: 14 of 18 closed, S08d built and NOT proven as `autobuild/wip/TINB4S08d.patch`, head bdc306594, `autobuild/PAUSED.md`.
- TAB1: 18 of 18, pull request 187, and merged with TS9B on `claude/bundle-6-a` (e2bae3552, pushed; 14 conflicts, K1 0 leaks of 3,492, tests by file green). To settle first: its `tools/accept/suites.json` moves time to `kpi:k1` (240 to 360 s) and `kpi:k1:selftest` (300 to 580 s) from other suites. That is written with its measurements in docs/DECISIONS.md (TAB1S10) and follows CHAIN.md, "Room in the acceptance time budget" (the caps stay); TS7B (360 s) and TS6C (465 s) did the same. But the standing word is that no limit of a gate is raised, so chain A makes `kpi:k1` faster by cause first (item 0 above) and then lands them with main's 240 and 300 s; if that cannot be done, the owner decides. Then an independent review (stronger model) of the merge, `packages/server-admin/src/tenant-access.ts` above all, main, GitHub.
- TS7B: GitHub green on b0c04a8bf (08:15 UTC); check-in trig_01T88bUZ62KCQbLyocXMRxro off; hand-over `autobuild/archive/TS7B/HANDOVER.md`.
