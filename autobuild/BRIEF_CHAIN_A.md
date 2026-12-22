# Report for the coordinator: chain A (first account), paused

State at 22 December 2026, 16:41 UTC. Written by the conversation "Work coordination brief"
(session_016VpDmnaWtSiqbzQitK2wtr) from the repository, the board and what each session reported.
"Reported" below means a session said it and this conversation did not check it again.

The owner's words (22 December 2026): "pause all the sessions for now until I coordinate the work
between the 3 accounts working on that repo and resume with a unique plan, create a brief that I can
have there to let the coordinator know exactly where you are at and not loose or have to redo any
work".

## 1. In short

- **Chain A is fully stopped.** The chain session, its ten track sessions and the part 39
  conversation are idle. All 12 scheduled check-ins and reminders that were on are switched off
  (none deleted).
- **Nothing is known to be lost.** Every branch is pushed. Unfinished work is on its branch as a
  patch, and each track branch has `autobuild/PAUSED.md` with the exact commands to continue.
- **Chain A has no pull request open and none in the lane.** Nothing of it blocks another chain's merge.
- **The ten tracks and part 39 are held on the board** (order 6), so no other chain can claim or
  rebuild them. Order 6 is for chain A only.
- **Chains B, C, D and E are not paused by this.** B and E were pushing at 16:35 UTC. The account of
  C and D has its weekly reset today at 21:00 UTC and may start again then; neither has joined the
  board, so an order there may not reach them.

## 2. Where each track stands

All branches are `claude/final-build-<track in lower case>`. `main` was 6befe96f.

| Track | What it is | Steps done | Pushed head | Has main 6befe96f | Unfinished work saved as |
| --- | --- | --- | --- | --- | --- |
| TINB2 | WhatsApp, Messenger, Instagram, website chat | 18 of 20 | 4d32f5af | yes, **merge untested** | nothing uncommitted |
| TS6A | Database registry, credentials, placement | 13 of 15 | e53aa3db | no | `TS6A-merge-main-6befe96f-paused.wip.patch` |
| TS10A | Generated tables for large record types | 14 of 17 | 639b7601 | no | `TS10AS09-paused.wip.patch` |
| TS7A | Standby engine, switch-over, rehearsal | 10 of 13, plus one step to add | 541a3b2b | no | `TS7AS04b-paused.wip.patch` (a plan, not code) |
| TS9A | Reporting copy for heavy reads | 6 of 9 | 9ca491ff | no | `TS9AS07-paused.wip.patch` |
| TVSP2 | `pnpm verify` back under its limit | 4 of 9 | 17b756fb | no | `TVSP2S05-paused.wip.patch` (review report, scripts) |
| TKNW2 | Knowledge in AI answers, playbooks | 0 of 10 | a1e1d171 | yes | `TKNW2S01-paused.wip.patch` (all code of step 1) |
| TINB4 | Lead matching and AI qualification | 0 of 12 | c716b667 | yes | none; plan ready, no code yet |
| TSCH2 | Booking by the inbox AI, calendars | 0 of 15 | 52612b57 | yes | none; plan ready, no code yet |
| TS9B | Stored totals in the record store | 0 of 16 | 94ae6759 | yes | none; **draft plan, not reviewed** |

Patches are in `autobuild/failed/` on the track's branch.

Also of this account:

- **TINT** (HubSpot, GoHighLevel, Housecall Pro): 10 of 15, head 098f0e83. Stopped earlier by the
  owner's order 5, with TINT2. Lifting this pause does not lift that one. Step 11 is in
  `autobuild/failed/TINTS11-stopped-by-owner.patch`.
- **Part 39** (lead finding, pull request 50): head 90b848c6, documents only. See section 5.
- **Chain records:** `claude/final-build`, head 7e909bbd, nothing unpushed.
- **T14C, T14E, T15V:** chain C finished and merged these from copied branches. The old sessions of
  this account must never be resumed.
- Waiting tracks, not started: TS9C, TS10S, TS10B, TS6B to TS6E, TS7B, TS7C, TS7E, TS7F, TEVL2, TWEM.
  Each needs a held track first, directly or through another one, so none can start by accident.

## 3. What is next in each track

1. **TINB2:** repair 3 failing tests; close the open security point (section 4); independent review
   of the merge and the repairs; acceptance (S13); documents (S14); pull request. Do not merge
   6befe96f again: 45 conflicts are already settled (`autobuild/reports/TINB2.merge.md`).
2. **TS6A:** redo the merge with the four commands in its `PAUSED.md` (30 conflicts settled in the
   patch, not reviewed; the restore was tried and works). 5 tests in `isolation/hosting.test.ts`
   failed; a fix is in the patch but was not run, and case 5 needs a real answer. Then independent
   review, acceptance (S12), documents (S13).
3. **TS10A:** finish the review of S09; merge main (22 conflicts in a trial, none settled);
   acceptance (S10), documents (S11).
4. **TS7A:** merge main (16 conflicts, none settled); add step S04b (without it a standby must not be
   used in production); harden (S11), acceptance (S12), documents (S13).
5. **TS9A:** apply the patch and pass the gate of S07; acceptance (S08), documents (S09); merge main
   (14 conflicts, none settled) with a new isolation review.
6. **TVSP2:** decide first who does it (section 6). Then: the review gate of S05 again (about 35
   minutes), merge main, set the baselines anew, measure, S06 to S09.
7. **TKNW2:** apply the patch, run the full verify, gate, independent review of S01.
8. **TINB4, TSCH2:** start S01 as planned.
9. **TS9B:** three plan critics, then `ab.mjs init`. Do not build from the draft.

**Already measured, do not repeat:** each `PAUSED.md` lists its readings. They hold for the code
before main is merged; the acceptance step measures once on the merged code.

## 4. Problems found

1. **An isolation check fails now and then, and nobody knows which case.** `pnpm kpi:k1 --gate`
   failed 1 of 2,510 cases on TINB4's branch, which has main and no product code of its own. Chain B
   saw 1 of 2,555 on T09F, also unidentified; its later runs passed. A real leak in main is not
   excluded. It should be named once, by one chain, before more tracks land. Command: `PAUSED.md` of
   TINB4, step 3. Known flaky cases: `autobuild/steps/T09FS09.md` on T09F's branch.
2. **TINB2 has a high security point open, on its branch only** (read in the code, not reproduced;
   main has no website chat channel). It must be closed before TINB2 lands, and the AI must stay off
   for website chat until then. Details and planned fix: `TINB2.merge.md`, point 5.
3. **`pnpm verify` is over its 1,000 s limit in several tracks.** Today TS9A timed out at 1,000 s and
   TS10A passed in 1,128.8 s (801.5 s on 18 December). The cause is not known.
4. **One test fails on two different branches:** `request-path/route-limiter.test.ts`, "600 POST
   /api/inbox/hooks/test". TINB2 blames its own refusal delay, but TS9A saw it fail without TINB2's
   code. Look for one shared cause, not two repairs.
5. **`pnpm test:split` is unreliable.** Chain B lists it as red on main (1,468 s against 960 s).
   TS6A may add a cause of its own: failures began at its step S06 and are not explained.
   TS9A reports 3 tests of `health/ready-route.test.ts` that always fail in that mode; chain B lists
   one of the same file.
6. **A product effect to decide (TS10AS15):** a role that may not read a field a page block needs now
   loses the whole block. In the CRM the viewer loses the deals board.
7. **The repository is public.** Findings and branch notes can be read by anyone.

## 5. Part 39: the design no longer matches what the owner wants

Pull request 50 holds a design and 17 track specs (303 steps, no code) that rebuild leadrank inside
the platform. The part 39 conversation reports a new direction from the owner on 22 December,
recorded as `OWNER` lines in `docs/DECISIONS.md` on that branch:

- lead finding is a service the owner's company runs from the admin panel; customers only order;
- a customer picks a budget and clicks advertise, and an automation splits it over the channels;
- cold email is built inside this platform and triggers lead finding first; it must also serve cold
  calling and other outreach.

So **do not land pull request 50 or cut it into tracks as it is.** It now touches part 41
(advertising, chain E). Two questions to the owner are open: where the description of a customer's
business comes from when they only pick a budget, and whether this work includes the Advertise page
and the budget splitter. That session recommends a smaller design that connects leadrank rather than
rebuilding it; the owner has not approved it. The owner also holds a separate hand-over file about
leadrank, which is kept out of this public repository on purpose.

## 6. Overlaps the single plan has to settle

- **TVSP2 has two owners.** Chain A holds the claim (4 of 9 done). `autobuild/COORDINATION.md` makes
  chain B the keeper of verify time, and its log lists TVSP2 as its own first keeper track. Pick one.
  Chain C also repaired some of the same tests another way (pull requests 92, 96, 110).
- **Four tracks change the inbox AI:** TINB2, TINB4, TKNW2, TSCH2. TINB4 and TSCH2 also meet on
  bookings when leads are merged.
- **Four tracks change the database core** (`packages/db/src`): TS6A, TS7A, TS9A, TS10A. TS6A and
  TS10A share 15 code files, TS6A and TS7A 12.
- **With other accounts**, shared code files counted from the branches: TINB2 with T12E 18, T09E 13,
  T09F 13, T09A 12, TADY 11; TS10A with T09A 12, T09F 10; TS6A with T12G 11, T09A 10. Many are lists
  that every track adds lines to. Counts for six branches (TADB, TADG, TADL, TADT, TADW, TIMPU1) are
  too low, because GitHub lists at most 300 files.
- **Who waits for whom:** TINB2 holds up TWEM and chain D's TIMPVH. TS6A holds up TS6B, TS6C, TS6D,
  TS7B, TS7C. TS6D, TS6E and TS7F also wait for chain B's T11F.

## 7. Proposed order (for the coordinator to decide)

1. Name the failing isolation case, and give verify time to one chain.
2. Land TINB2: closest to done, and another chain waits for it.
3. Land TS6A, then TS10A, TS7A and TS9A one after another. Merge main into each only when its turn is
   next, because each landing changes the files of the others.
4. Start TINB4, TKNW2 and TSCH2 once TINB2 is in main. Starting earlier is possible, at the price of
   more conflicts.
5. TS9B: have the plan reviewed at any time; it touches no code yet.
6. Part 39: answer the two questions, then design again together with part 41.

Size by the board's own estimate: 210 steps left for chain A, about 0.64 weeks of one account's
usage. This account's week started today at 16:00 UTC.

## 8. How to resume without redoing work

**The same account:**

1. Record the owner's order to resume, then lift the hold, for the chosen tracks only:
   `node autobuild/coord.mjs unhold <track>... --chain owner --order <n>`
2. Switch on the check-in of the chain session first, then those of the chosen tracks.
3. Tell each session to follow its `autobuild/PAUSED.md`. A message saying "resume" is not enough for
   TS6A, TS7A and TINB2: they have a merge to settle first.

**Another account takes a track:** move it with an owner order (`coord.mjs home` or `pass`, then
`claim ... --branch <copy>`), work on a copy of the branch, and run `node autobuild/ab.mjs takeover`
(`autobuild/COORDINATION.md`, section 2). The old session must then stay stopped. TVSP2 also needs a
PostgreSQL setting in a new container; its `PAUSED.md` says which.

| Track | Session | Check-in (switched off) |
| --- | --- | --- |
| chain session | session_016VpDmofqeEMTHahKnhzyj4 | trig_019pUwX2b8YkLrGa6ebNnE4C |
| TINB2 | session_016VpDmneYyxFyhp4iuMspVL | trig_01Tc4C16toQr6oN8T4FjDCLB |
| TS6A | session_016VpDmmYUaty63GoAJrArpd | trig_01GEmooSeNtKv1ofAj7M6RpH |
| TS10A | session_016VpDmmSUvdwFYu7qaRSAy4 | trig_01QEbNoF7AvBhJZKWtV5zFhA |
| TS7A | session_016VpDmm795ZB1KZbFQSyBGr | trig_01Q2jrqxDaiCnYGoHEqMeK5n |
| TS9A | session_016VpDmk2rLkBb6BY7pTjP86 | trig_01P4JiBWKYyceY6BHvzSJovY |
| TVSP2 | session_016VpDmnuBYi12xSJ4F4zMYG | trig_013rUyhqCsWbGQHp49K16KtF |
| TKNW2 | session_016VpDmmLwnyxet4GLjQL6Qy | trig_01U4ZANtSyLv8fm8eRFse9CS |
| TINB4 | session_016VpDmmeQWy74ZJ2Swpfb34 | trig_016xENv9938aW6vvDnrNavtM |
| TSCH2 | session_016VpDmn71B6eCykWV8NqTL5 | trig_01QToSrHSZi6FBr9f5aNJdMd |
| TS9B | session_016VpDmm2L7CGB1ipcnLqRiv | trig_01QDtfjgWZcRKucv1yNdjc1K |
| part 39 | session_016VpDmnnWDBYJyphEJBQLTr | trig_0111PDDFvyRiipAPBNQqCoSK (one time, 17:18 UTC today) |

## 9. What was not checked

- No test was run for this report. Test results are the sessions' own.
- Not saved, on purpose: 187 MB of TVSP2's raw run logs; their figures are in its reports.
- GitHub's checks on pull request 50 and `verify` on main 6befe96f were still running at 16:41 UTC.
- The three other chains were read only through the board, their branches and logs.
