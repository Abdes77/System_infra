# Chain A, hand-over of 30 December 2026, 18:00 UTC

Chain A rests until Tuesday 5 January 2027, 16:00 UTC (the owner's 80 percent rule, orders 995 and 1206). Every track below is pushed, stopped and released; its own hand-over is `autobuild/handoff/<TRACK>/HANDOVER.md` **on its branch**. Whoever takes one works on a copy (`<branch>-<chain letter>`), reads that file first and claims it.

## First: the lane

1. **329, repair: the merge guard of `autobuild/ab.mjs`** (1162, 1199) and `webhooks.test.ts`; branch `claude/final-build-bundle-18-a`, head `5a5a9a9750`, on main 4695771d6c, deploy nothing. Land it when green: every track waits for it (TWS1 stands still). A track can take the file alone from commit `8e16c6c9d0` (`claude/keeper-ab-merge-a`). Three readings by a reviewer; the last small repair is the one they described and was not read again. One low point stays (2b in `autobuild/reports/KEEPERAB.review.md`).
2. **291, TUI16** (the AI chat screens): finished, all 18 steps, no review owed, deploy nothing; head `f2e9848e3e` holds main 44b7b2e62c. GitHub's run 52801338475 was still going. Main 4695771d6c conflicts in seven files, lists and documents only; the pull request text says how to join each.

## Tracks, in the order of 372

| Track | Branch, head | Closed | What is next |
| --- | --- | --- | --- |
| TBLK1 | `claude/final-build-tblk1` 5dcae2d03d | 6 of 10, S07 complete and green on GitHub | review of S08 (its gate is green), S08 and S09 in one whole run, S10. TBLK2 to TBLK6 wait for it; TBLK2 can plan on this branch |
| TUI01 | `claude/final-build-tui01-f-a` a82ce368f7 (draft 327) | 14 of 17 | Record GitHub's run 52800768187, which is on 0e435d06fc; then finish S21 (its work is pushed unfinished, unchecked, unreviewed); see its HANDOVER.md |
| TUI02 | `claude/final-build-tui02-e-a` 65863a67a2 | 12 of 25 | S09 is wip, S10 a reviewed patch |
| TUI04 | `claude/final-build-tui04-d-e-f-a` efd880b1c1 | 23 of 28 | S16 as two patches, review unfinished |
| TUI09 | `claude/final-build-tui09-e-a` d4f92199a8 | 17 of 21 | S16 built, run 52800527717; its gate uses GitHub's run only when main is in the head and it is green at the first try |
| TUI10 | `claude/final-build-tui10-d-e-a` e9efcdc7fe | 21 of 24 | S18: whole verify and review; the rights review is owed |
| TUI23 | `claude/final-build-tui23-a` 8b566f2c58 | 16 of 21 | review of S17; the Fable review is owed |
| T15I | `claude/final-build-t15i-f-a` 7ae09d6857 | 26 of 30 | whole verify of T15IS17b (platform 4175), S18 to S20. **First landing in money**: T15U, T15N, T15R, TSAL2 and TWRK2 wait. The kinds of kept data: 1190 and 1205 |
| T15U | `claude/final-build-t15u-f-a` 2c11317b26 | 18 of 20 | only after T15I is in main; nothing wakes it by itself |
| T15N | `claude/final-build-t15n-f-a` | 5 of 13 | after T15U and T15I |
| TS6B | `claude/final-build-ts6b-f-a` d38361562e | 24 of 26 | gate of the acceptance step, documents, closing: a short way to a landing |
| TINB4 | `claude/final-build-tinb4-e-f-a` 972a86bf9c | 22 of 24 | S10, readings into S11, closing: a short way too. TEVL2 waits for it |
| TS6D | `claude/final-build-ts6d-e-a` 99004c01e | 28 of 32 | S13c, S14 (the refusal cross_region must be in); a Fable review of a merge is owed |
| T12H | `claude/final-build-t12h-a` c8d9ad8fb6 | 15 of 33 | whole run of S06 to S08a, S08b is wip |
| TS10B | `claude/final-build-ts10b-e-a` ff02a1afa2 | 27 of 44 | review of S24, then S25 |
| TAB3 | `claude/final-build-tab3-e-f-a` 7c90be6f7e | 23 of 26 | the required review of S14b, S15, S16. TAB4 (`claude/final-build-tab4-a`, step 14 of 24) waits for it. Two low points for the reviewer of S14b are with the coordinator, not in this public repository |
| TAS1 | `claude/final-build-tas1-a` 47960ab4a | 25 of 31 | repair of `kas-speed.test.ts` first; KAS8 stays recorded as missed (82 of 50 ms) |
| TADF2 | `claude/final-build-tadf2-a` 273d3a9932 | 15 of 36 | sleeps until TADS says that the spending cap rule is proven (1130, 1131) |
| TS7E | parked | | a question for the owner (order 1000): may `state.json` go back one step. TS7F and TS7G wait |

TUI19 and TUP5 are in main and closed.

## For the keeper

Open and nobody's yet: 1144 (`writeOutbox`, a statement per event), 1178 (`export-moved.test.ts`, cause not known), 1185 (typecheck does not read `tools/`), 1201 (a role check whose database goes silent after sign-in never ends: a limit in `lookAt`), `portal-links.test.ts` "T20D attack 3" and TUI16-F3 near their five seconds, TS6B-F28 (`not-compared.test.ts` in split mode). In `autobuild/FINDINGS.md`: KEEPER-PLANS-1 (statements planned anew, a step of its own), KEEPER-PWA-1 (`test:pwa` over its 60 s), KEEPER-ROLE-1, KEEPER-STORE-1, T20D-F11.

Rules that saved time: never run the database tests of two worktrees with different migrations at once (each drops the other's template); after switching branches in one worktree look for left-over folders under `apps/` before `pnpm check`; a bundle of two tracks needs the tests that count entries (menu, tables, contract) before its run, not after.

No deploy was made. Deploy lines since the last list: TADY (tenant 4105, 4107 to 4109, platform 4106, 4172, 4173), TUP5 (tenant 4700, platform 4701), TIP10 (a header value of the client app); 314, 319, 322 hold them.

---

Older hand-overs of chain A: the history of this file.
