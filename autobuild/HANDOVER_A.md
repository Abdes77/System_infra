# Hand-over of chain A, 23 December 2026, 16:50 UTC

> VOID since 17:07 UTC (orders 66 and 67): the usage was reset, chain A goes on. Kept for its table only.

The first account reaches its weekly limit between about 17:15 and 17:45 UTC. From then chain A and the
coordinator are silent until Tuesday 29 December 16:00 UTC, or until the owner uses the usage
reset. Every track session resumes by its hourly check-in once there is usage again.

## Main and the lane

- Main is 7e4746361 (T14K, chain C); its own run is 51380086185. b97228fce (bundle of twelve) is NOT deployed (order 71).
- **156** (repair of main, tests only) is at the head, head 5dd9cbf30, checks since 16:47 UTC, reviewed. Chain A
  lands it when green, if the account still runs. If it does not: nobody lands it for chain A
  (order 36); the lane's rule holds (skip after 3 h), and its commits may be cherry-picked.
- **155** (TKNW2, head 6f4e2899e) and **157** (T21C, head 6ed8a38be) are closed and reviewed. They
  left the lane, so that nothing waits for an absent account, and are held on the board. At the
  return: `unhold TKNW2 T21C --chain a`, join again; each merges main at the head. 155 brings
  migrations 3710 and 3711, 157 nothing.

## Tracks at work (branch `claude/final-build-<name>`, head at 16:50 UTC)

| Track | Steps | Branch end, head | Next |
|---|---|---|---|
| T09A | closing | t09a-a, ac673b070 | pull request |
| TAS9 | closing | tas9, f23f4ccdb | pull request |
| T09E | 9 of 11 | t09e-a, d28e18bc7 | acceptance |
| TAS10 | 9 of 11 | tas10, f5d51689b | TAS5 and TAS4 wait for it |
| T11F | 18 of 20 | t11f-a, ef4f2bd05 | documents, merge of main with four repairs (reuse d675b8be1 of TS6D and TS6B's lines), KL5 stays missed; T12H, TS6B, TS6D, TS7F wait for it |
| T12E | 20 of 22 | t12e-a, ad8ef947e | merge of main, closing |
| TS7B | 15 of 22 | ts7b, c4a92ab52 | TS7E waits for it |
| TWS7 | 13 of 16 | tws7, 408491082 | |
| TAB1 | 13 of 17 | tab1-engine, 5e7165d3b | S10, S11, S12: TAB2 and TAB3 wait for their commits |
| TSCH2 | 13 of 17 | tsch2, fab5dfc32 | |
| TS9B | 12 of 19 | ts9b, 83416e5a7 | TS9C waits for it |
| TWS9 | 12 of 19 | tws9, dbb631f3b | has TWS18's countDoor commit 6c3259f71 |
| TWS18 | 13 of 21 | tws18, 6c3259f71 | |
| TAB2 | 14 of 26 | tab2, b7fd2338c | |
| TS6C | 10 of 16 | ts6c, 76f2e748d | |
| TINB4 | 9 of 15 | tinb4, 70165b2ea | TEVL2 waits for it |
| TVSP2 | 9 of 15 | tvsp2-b-a, 0feff29a2 | its autobuild/HANDOVER.md; KINB9 |
| T20B | 9 of 15 | t20b, e84b0dff7 | T20D waits for it |
| TS10B | 9 of 40 | ts10b, 9b45b33a3 | step 09a from its parked patch; TS10A-F3 open until then |
| TAS8 | 7 of 17 | tas8, b1b83573c | TAS1 waits for it |
| TS6D | 7 of 33 | ts6d, 39d5eadf2 | |
| TS7C | 6 of 17 | ts7c, f6cc10ec4 | waits for TS6B after 09c and 09b |
| TWS5 | 6 of 16 | tws5, b626e85ef | |
| TS6B | 5 of 19 | ts6b, 2509700ce | needs T11F in main to close |
| T13B | 5 of 14 | t13b, 77fa75b01 | TAS1 waits for it |
| TAB3 | 5 of 23 | tab3, 1b1f584ec | |

## Parked (work pushed, check-in off; a message starts them)

| Track | Steps | Head | Check-in | Waits for |
|---|---|---|---|---|
| TAS3 | 5 of 11 | d8ae3a27f | trig_016aN2F9ndvW7GfLZcbcxY1W | a place |
| TAS5 | 4 of 17 | 2fd0d5f7e | trig_01WNx1yjAFd5Son71rAPSeqK | a place |
| TS9C | 2 of 13 | 16d96f87a | trig_01NnR5sMWMT3sFvqNJuQWqG4 | TS9B |
| TEVL2 | 7 of 11 | 435fd94de | trig_01X7Pcrq8NYyPg3vNEz6fmCG | TINB4 |
| TS6E | 2 of 15 | 29b213dee | trig_01AozvSjZANirf5wDkNirsFF | TS6B, TS6D |
| TS10S | 3 of 8 | e26b078ff | trig_01NqEhyzXe5FXzjEgiPLaBp1 | TS10B |

Notes to give at waking: in CHAIN_LOG.md, 16:07 UTC (TS9C).

## Keeper's work

- K1 near its 240 s limit: NOT solved. `claude/final-build-k1-split-a` (902673d9d, pushed, no pull
  request): 309 to 293 s on this slow container, one run each; 2,791 cases, 0 leaks in the
  self-test's fault-free run. `procedures.test.ts` in three files, attack 10 books a day ahead,
  config-conversion loads two steps, the test:split record says `fail` again (T12G's true reading).
  Not proven: a green `pnpm kpi:k1` (its one run had 2 failures, repaired since), full verify,
  attack 10 across a half hour, the gain against plain main. Needs: merge of main (new table
  tenant.country_pack_entities), K1 twice, an independent review. Half of the time is each file's own
  import and world (54 files, about 30 worlds of 5 to 6 s): next lever, fewer worlds; a fourth
  worker is against the recorded rule and unmeasured here. TS7A-F1 not done.
- KINB9 and the slow test phase: TVSP2.
- Everything else open is in FINDINGS.md. Not to be switched on before their findings are closed:
  AI replies (TKNW2-08-1 to -3, F-TINB4-S06d-4 and -5), any `workflows.*` key (trigger_user).
