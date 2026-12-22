# Brief for the coordinator: the second account (chains B and E), paused 22 Dec 2026, 16:47 UTC

The owner's words (board order 7): "pause all the sessions for now until I coordinate the work between the 3 accounts working on that repo and resume with a unique plan, create a brief that I can have there to let the coordinator know exactly where you are at and not loose or have to redo any work".

This file is on branch `claude/final-build-b` (chain B's records). Everything it names is in git or on GitHub; nothing lives only in a session.

## 1. What was done to pause

- **Scheduled check-ins.** All 27 of this account were disabled, not deleted (list in section 7). To resume, enable them again with `update_trigger enabled=true`; nothing has to be rewritten.
- **Running sessions.** Each one was told to stop its agents, commit all work (half-done work too) in a commit starting `PAUSE:`, push its own branch, and report to chain B. The sessions are: 10 chain B tracks, chain E's chain session, 11 chain E tracks, and the owner's coordination session (told to merge nothing, PR 115 included).
- **Board.** The order is recorded on the board as order 7. Chain A recorded the same pause for itself as order 6.
- **Nothing in flight on main.** No merge is running, and no chain B pull request is open.

## 2. Main right now

- Head `6befe96f` (the merge of PR 114, TADF, chain E), 15:05 UTC.
- `e2e`: green.
- `verify`:
  - The first run was red on two time limits only: `packages/server/test/feed/memory.test.ts` "1000 polls with nothing new cost 0 tenant statements" (18 s), and `packages/server/test/request-path/request-path.test.ts` "a locked tenant answers 402 …" (5 s).
  - Chain B re-ran the failed job once at 16:28. That run was still in progress at 16:50. Its result is the first thing to check on resume (run 51090661037).
- The lane (`node autobuild/coord.mjs lane`):
  1. PR 115, chain "owner": rules documents and the board selftest repair. At the head, not merged.
  2. PR 116, TADL, chain E.
  3. PR 117, TADT, chain E.

## 3. Chain B: 20 tracks merged into main

T05, T06A, T06B, T06C, T08D, T09B, T09D, T10D, T11A, T11D, T11E, T13C, T13E, T13F, T19A, T19W, T20A, T20E, T21A, T21B.

The merge checks of each are in `autobuild/merge-checks/`. PR 107, the preview security fix for T12D, is also merged.

## 4. Chain B: 10 tracks being built (paused)

Each track's branch is `claude/final-build-<id>`. The head is the head at 16:50; the step state comes from that branch's `autobuild/state.json`. "Behind main" is how many commits main has that the branch lacks; each track merges main itself as its first act on resume. None of these tracks has an open PR.

| Track | Session | Head | Steps done | At pause | Waited for by |
| --- | --- | --- | --- | --- | --- |
| T09A | session_01LiNex31z7EWD94BdNFubvC | 11c0a3e49 | 8 of 18 | T09AS09 (apiKeys) build, attempt 1, stopped before its report | T19C, T19S |
| T09E | session_01LiNewyVWhzN96aigM3Jxi5 | fdf235097 | 4 of 10 | T09ES04 review, attempt 2, stopped before its full verify ended | TF14 |
| T09F | session_01LiNex2PAoAGgfwGQ73Rj2f | e483fca7c | 9 of 12 | T09FS09 (isolation, hardening) build, attempt 1 | TIMPDW (d), T19C |
| T11F | session_01LiNex2ikmPCHiggKKTfgQa | 1d1f93d5e | 13 of 20 | T11FS14a review, attempt 1; closing notes are in the repository | TS6D, TS6E, TS7F (a), T12H |
| T12D | session_01LiNex3fWLfHhJPGwXzPp15 | f3e6959ed | see its report | main merged at 15:40; still owes the swap of T12DS06a for the #107 design, with a review | T15I, T18L (c), T12I, T20B |
| T12E | session_01LiNex1LzZEuNPCRkYYedHB | b567a243c | 12 of 23 | T12ES11 (SCIM tokens) review | (none) |
| T12F | session_01LiNex4CBYqzKxFbhehpED6 | 678bddfbd | 4 of 8 | T12FS04 review (started 08:41 today) | (none) |
| T12G | session_01LiNewzi1Zf9fZ1H6g7rnJG | 6ae01b37b | 7 of 11 | T12GS06a (acceptance) build, attempt 1. Main is merged and reviewed, full verify exit 0 (1,357 s), e2e passed twice. Left: acceptance, documents, closing | T12H |
| T13D | session_01LiNex3KJQmJK3wHsNu82VB | 540b0d52f | 9 of 12 | T13DS09 (harden) build, attempt 1, gate not passed | T13B, TIMPU3 (d) |
| T21C | session_01LiNewyuCzDBDFi6j49XRs8 | 84c8d4f1c | 11 done | T21CS09e build. T21CS06b repairs `print.test.ts` (T10A case 8 at 3.9 to 4.8 s against 5 s), by cause. Many earlier steps were replanned (marked replaced) | (none) |

The exact report of each session (head after its PAUSE commit, next action) is added to section 8 as it arrives.

## 5. Chain B: 9 tracks not started, all waiting for a need

| Track | Needs |
| --- | --- |
| T12H | T11F, T12G |
| T12I | T12D, T12H |
| T13B | T13D |
| T19B | T12H |
| T19C | T19B, T09A, T09F |
| T19S | T19B, T12I, T09A |
| T20B | T12D |
| T20D | T20B, T20C |
| TF14 | T12I, T09E, T19B, T19C, T19S |

T06D and T20C are built by chain E: T06D on session_01LiNex1d3hdsTT4DvCsjuhS at 1 of 8 steps, T20C on session_01LiNewzp8RAcHGdYQYFm5qS at 1 of 5. T20C is wanted by T20D.

## 6. Chain B as keeper of main (COORDINATION.md section 4): open list

Each item is repaired by cause. No limit is raised and no test is loosened. A frozen contract test also needs its line in DECISIONS.md and an independent review.

1. **Verify time and the tests that time out under load.** The suite grew from 55,640 to 57,620 tests (2,010 to 2,205 s of `pnpm test` on GitHub), so a different file runs out of time in each run:
   - feed/memory.test.ts;
   - request-path 402;
   - ai-eval/builder.test.ts (then `CONFLICT` in the next case);
   - `packages/db/test/contract/sql-isolation.test.ts`: frozen contract, 4 cases at 5.0 to 5.5 s, time only, no leak;
   - print.test.ts (being repaired in T21C);
   - online/0301_record_links;
   - procedures/builder.test.ts;
   - e2e/crm.spec.ts:81, once.

   Chain A's TVSP2 (verify speed, 4 of 9 steps) is about the same problem. Do it once, not twice: either chain A finishes TVSP2, or it is passed to the keeper.
2. **`pnpm test:split` is red on main itself** (found by T12G):
   - It takes 1,468 s against its 960 s limit. `docs/acceptance/suites.json` still holds the 17 Dec figure: 826.5 s for 905 files, against 1,504 files now.
   - Three cases fail every time in split mode: `server/test/health/ready-route.test.ts` (counts twice with two databases), `server/test/online/1415_money_default_entity.test.ts` "a run stopped on B resumes after A", and `tools/money/test/default-entities.test.ts` (exit 1).
3. **The full local verify takes 1,080 to 1,624 s** on a 4-CPU container, above the 1,000 s aim. Tracks gate their steps as COORDINATION.md section 7 says and run the full verify at acceptance and closing.

Other open findings for the owner:
- The workflow `ai` step (T13F) does not check `ai.tokens_month` (autobuild/FINDINGS.md).
- #107 has two low gaps: a chart grouped by a draft-only field is inexact, and a live-preview button that only sets a draft-only field saves nothing.
- T20E has a low finding, PD-3.
- HOSTING_PORTAL_PROJECT_ID is in docs/HUMAN_TODO.md.
- The reviews owed to Fable are listed in autobuild/FABLE_OWED.md.

## 7. The 27 disabled check-ins (enable these to resume)

| Check-in | For | Session |
| --- | --- | --- |
| trig_01XDC1zjQtXPj197xDb5jXK4 | chain B, hourly at :32 (board routine) | session_01LiNex3KCxJiPcZVFYKhg41 |
| trig_012ydRzaPZxDtrp8rQ1XsxbT | chain B keeper, one-shot: the result of main's re-run | session_01LiNex3KCxJiPcZVFYKhg41 |
| trig_01VFAmtKCw3vZYWdR5QVkVyb | T09A | session_01LiNex31z7EWD94BdNFubvC |
| trig_013rmsBBR1w7cUb2w2xPVCwj | T09E | session_01LiNewyVWhzN96aigM3Jxi5 |
| trig_01GPDsmNRBdiLVxBx7rFpGBH | T09F | session_01LiNex2PAoAGgfwGQ73Rj2f |
| trig_01C3K8z5caNTwsKi43WA9EbP | T11F | session_01LiNex2ikmPCHiggKKTfgQa |
| trig_01BDX6snUotAiNAoKoKSnYmY | T12D | session_01LiNex3fWLfHhJPGwXzPp15 |
| trig_01GGmXaRDkyfHv5G3iRtvRpq | T12E | session_01LiNex1LzZEuNPCRkYYedHB |
| trig_015DVck81DRS3uaan25Zr7vH | T12F | session_01LiNex4CBYqzKxFbhehpED6 |
| trig_011nc6suo75Cda2Zhf1zvmsp | T12G | session_01LiNewzi1Zf9fZ1H6g7rnJG |
| trig_01AgLT8YFR5NHwX5LLesejSR | T13D | session_01LiNex3KJQmJK3wHsNu82VB |
| trig_016ibyDz9d2Gatvig7gAyqk1 | T21C | session_01LiNewyuCzDBDFi6j49XRs8 |
| trig_01HxSGMczmViWjpL1Cracf84 | chain E, hourly at :34 | session_01LiNex1M42LrVkP4TRdz6q8 |
| trig_01MzvUEKrPD8J5mro8GgXpuA | chain E, one-shot after the weekly reset (Thu 24 Dec 21:05) | session_01LiNex1M42LrVkP4TRdz6q8 |
| trig_019TKMiTeYmSVpCfLdPoU1TJ | T06D (chain E) | session_01LiNex1d3hdsTT4DvCsjuhS |
| trig_01VafxU87JYLhNwt2egffBDn | T20C (chain E) | session_01LiNewzp8RAcHGdYQYFm5qS |
| trig_01SUQ3GSQj21gNstP6qX9JMK | TADT (chain E) | session_01LiNex1EhHMYJobptab1jmU |
| trig_01BKaczFLvAohoVJtqaN3hqo | TADT (chain E, second check-in) | session_01LiNex2W1Jh3JbmuBrW9tF6 |
| trig_01QLy9gB7zxwWGPs5rVPaVtF | TADK (chain E) | session_01LiNewynApN6q64Yceo1WrK |
| trig_01GxyN9uefvmbx77wLVUo9mR | TADH (chain E) | session_01LiNex3Woxi9Zt6PJfe3G2D |
| trig_015x9AHkPNc2cKdQ4qLAbTwZ | TADG (chain E) | session_01LiNex2pyKuECfmqtrWKvp9 |
| trig_01FJNffUcuuYgDmcfdMgdmkJ | TADL (chain E, PR 116 in the lane) | session_01LiNex3cw3y2ucirpZDiMUS |
| trig_01EkqCKTdoYLQGXEfzZA89Pt | TADY (chain E) | session_01LiNex15go1CQAPNbHyPUEa |
| trig_01HyaHLFwY6fEsWymBjnTG3K | TADB (chain E) | session_01LiNex3ttVXDaAgweFziXj5 |
| trig_01SfQpvoY2PazNUV6f7GWtpN | TADW (chain E) | session_01LiNewzqJ7G1wHSipk44WoT |
| trig_01MhsmrfHYCtCJLoqWS34A7v | owner's coordination session, one-shot: re-check PR 115 | session_01LiNex3GjNTZZi2XZJxnUDV |
| trig_01EM7FDgABkk8T7nSzvuKehW | owner's coordination session, one-shot: are chains C and D on the board? | session_01LiNex3GjNTZZi2XZJxnUDV |

The one-shots are past their time if the pause runs long. Recreate them only if still needed.

### Chain E's tracks at 16:50, from their branches

| Track | Head | Steps done | State |
| --- | --- | --- | --- |
| T06D | 3bd5e3d5f | 1 of 8 | review of step S01a |
| T20C | 18a7197c4 | 1 of 5 | review of step S01 |
| TADT | fa36c8952 | done | PR 117 in the lane |
| TADL | a8eaa0d8c | done | PR 116 in the lane |
| TADG | 4ba06aeda | 21 of 23 | main 6befe96f merged |
| TADK | 32cd01d77 | 14 of 23 | |
| TADH | 64b526865 | 13 of 21 | |
| TADY | 4369b2bcf | 9 of 25 | |
| TADB | bff3b13df | 15 of 23 | |
| TADW | 95f902725 | 18 of 24 | |

Chain E's own report goes in `autobuild/CHAIN_E.md`.

## 8. How to resume without losing or redoing work

1. **Decide who owns what.** The board's catalog (`node autobuild/coord.mjs board`) is the list. Chain B's tracks stay claimed by chain B with the sessions above. If the plan moves a track to another account, that account continues on a copy of the track's branch from its PAUSE head (COORDINATION.md section 2), never from scratch. The track's `autobuild/state.json` says which step and attempt come next; finished steps are never rebuilt.
2. **Tell chain B to resume** with one message in its conversation, or with an order on the board. Chain B then:
   1. enables the check-ins of section 7;
   2. sends each paused track session "the owner resumed: continue from your PAUSE commit";
   3. checks main's re-run and starts the keeper repair if main is still red;
   4. starts no new track before the running ones are back.
3. **Each track session, on resume:**
   1. merges main into its branch;
   2. re-runs the step in progress from its recorded attempt (the half-done work is on the branch);
   3. goes on by `autobuild/CHAIN.md`;
   4. closes by COORDINATION.md: the lane, and GitHub's verify and e2e green on the head that contains main.
4. **A session that has died during the pause** is replaced by a new session on the same branch with the takeover line of CHAIN.md. Its PAUSE commit and state.json say where it stopped.

## 9. Reports from the sessions after the pause order

Added below as they arrive.
