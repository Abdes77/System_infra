# TUI01, part B: stopped by order 1206, 30 December 2026, 18:00 UTC. This part is current

**Closed on 1 January 2027: 17 of 17 steps.** The run is in `autobuild/archive/TUI01/`; its last merges are described in `MERGE_B7.md` to `MERGE_B9.md` here. What stands below is history.

Chain A's session session_016VpDmnFsUEMx5GCniGwUhX stopped; the track is released on the board. Branch `claude/final-build-tui01-f-a`, draft pull request 327. 14 of 17 steps are closed (S10 to S20 with S14b, S14c, S17b), each reviewed; main 44b7b2e62c is merged and reviewed (`MERGE_B3*.md`).

**What S21 still needs:** its builder was stopped in the middle; its work is in the last commit, UNFINISHED, with no report: which of its tests ran is not known, nothing of it counts as passed, and nothing of it is reviewed. The next builder checks and finishes it (`harden.spec.ts` for points 1 to 5, the pictures of point 7 anew, since `.tmp` is lost, the reading of the texts, the table of point 8, the whole `pnpm test:e2e`, every command under "Done when", the report); then the review (Fable) and the full run of S21, which is local (S22 compares its record).

1. **The whole run of S13 to S20** is GitHub's run 52800768187 on 0e435d06fc (the last commit before S21's work). It was still going at the stop; nobody has read its result. S21's gate asks for it. Every job green: record it for that commit (the script reads HEAD, so in a worktree of its own):
   `git branch s20-proof 0e435d06fc && git worktree add -b s20-run ../s20 0e435d06fc && cd ../s20 && git branch -u s20-proof && node autobuild/steps/tui01-checks.mjs github TUI01S20`,
   then copy `../s20/autobuild/handoff/TUI01/TUI01S20-full.json` to the same place here and to `.tmp/`. A red job: read it first; a chance red outside the track gets its one re-run; anything of ours is repaired, and the run made again.
2. Take over: a copy of the branch as COORDINATION.md section 2 says, `branch` and the session line in `plan.json`, `node autobuild/ab.mjs takeover`, `watchdog`, `resume`, `start`. It issues S21's build anew (attempt 1); tell the builder that unfinished work is in the tree.
3. Main is at 4695771d6c already (TUI19: the staff console, which S18 changed too). Merge it only BETWEEN two steps, before S22 at the latest, with its review; first take the repaired `ab.mjs` (orders 1199, 1203, 1207: 8e16c6c9d0, pull request 329).
4. A review's report needs a line that begins `Ran: `; look before the gate (it cost S18 and S20 a try each). A push while pull request 327 is open starts a run of every job: `[skip ci]` in the last message, unless the run is wanted.
5. After S21: S22 (readings), S23 (documents), then CHAIN.md step 6: archive to `autobuild/archive/TUI01/`, delete `autobuild/specs/TUI01/`, the text of 327 written in full, out of draft, the lane.

For the pull request, "not verified": staff passkeys by hand on a local stack (the server's file is protected; the browser test maps the address); the ended session on `/shared/<id>` in a browser; a sign-in begun on the signup page by somebody with an authenticator (unit tests only); the texts for `method_not_allowed` and `NETWORK_NOT_ALLOWED` on the platform address (unit tests only). Low findings on the server, left: S17's report, three points; the contrast 4.15:1 of red text in the design pack `compact-dark-topbar` (S15's review).

---

# TUI01, part B: chain A goes on, 29 December 2026. Replaced by the part above

Branch `claude/final-build-tui01-f-a` (a copy of chain F's), session session_016VpDmnFsUEMx5GCniGwUhX, taken over with `ab.mjs takeover`. The pause of 25 December is over.
- Main 5067f0a71 is merged (no conflict); typecheck, lint and check exit 0 on the joined code. First load 344.46 kB (`shell-now.json`).
- The first-load budgets are planned anew (design file section 7, `tui01-checks.mjs`, SPEC.md, plan.json, S11's brief): points 1, 1b and 2 of "Next" below are done.
- 29 December, 22:00 UTC: S11 to S14 are done; verify group 1 is proven (`TUI01S12-full.json`, 142,738 passed). New step S14c after S14b: the sign-in suite takes 344 s of 420 s, its files are to run side by side before S15 to S21 add to it.
- How to change the plan: `ab.mjs pause` BEFORE the gate that closes a step (it then issues nothing), gate, change, `replan`, push, `resume`. A change made after the next step was issued fails that step's gate (it cost S14b one attempt).
- 30 December: S14b and S14c done (the sign-in suite now takes about 220 s, two files side by side). Verify groups 2 and 3 are proven on GitHub (order 1031): after S15's gate open the DRAFT pull request, wait once for its jobs, `tui01-checks.mjs github TUI01S15`, commit the record; meanwhile S17 is built. A gate's push while the draft is open starts a run: cancel it unless it is the one that counts.
- 30 December, 09:00 UTC: S15 done. Main is merged twice, each merge reviewed (`MERGE_B1*.md`, `MERGE_B2*.md`). Verify groups 2 and 3 are ONE now: S13 to S20 share one whole run after S20 (orders 159, 1123; design file section 7); before it, merge main (its conflicts: api.ts, router.tsx). S17 is done.
- S17b is new: the sign-in suite's time, before S18, S19 and S21 add to it.
- 30 December, 17:20 UTC: S17b to S20 done (14 of 17). Main 44b7b2e62c is merged and reviewed (`MERGE_B3*.md`). Paused only for the whole run of S13 to S20 (`TUI01S20-full.json` here once it is green); then `ab.mjs resume` and S21.
- Next: the whole run, then the loop from S21. `autobuild/state.json` says how far it is. The full verify of group 1 follows S12's review.

---

# TUI01, part B (sign-in and one's own account): hand-over, 25 December 2026, 21:05 UTC. Replaced by the part above

Chain F, branch `claude/final-build-tui01-f`, session session_016RdqYhPNveq7C5s6uKTR7F. The account's week ends at about 21:10 UTC; it opens again on Thursday
31 December 13:00 UTC. The check-in (minute 37) stays on and restarts the work. Another chain that takes over: a copy of the branch, `node autobuild/ab.mjs takeover`.

## Where it stands
- Plan: 15 steps S10 to S23, reviewed in two rounds (`autobuild/PLAN_REVIEW.md`); shared rules `autobuild/steps/TUI01B-DESIGN.md`, section 7 = duties of the track session.
- **S10** (tabs tell each other of sign-in and sign-out) is DONE: built, reviewed on Fable (approved with one repair), both gates green, 21:01 UTC.
  One small gap named there and left: on a workspace, a message that comes before `Root` has loaded the code is not heard; focus and polls cover it.
- `ab.mjs` is PAUSED (this is only the week's end): after the reset run `node autobuild/ab.mjs resume`. S11 was issued and never started: no agent works on it.
- **First load, S11a** (texts of the feature keys out of the shell, 347.96 -> 344.2 kB): stands alone as 695c6cd61 on main c235e15c79, merged here by ba63b2a8a, given to the
  chain session to land. Reviewed at d9ad4c7e8 (`TUI01S11a.md`, `TUI01S11a.review.md` here); the merges and the three added keys after it are not. No full verify and no browser suite ran on it.
- Baseline of the tests: `tui01b-baseline.txt` and `.json.gz` here (138,365 tests, 3,123 files, f85fe13866).

## Next
1. DONE 25 December: the branch is one again (the merge of S11a and main c235e15c79 with S10). On the joined code nothing has run yet but what stands below.
1b. The first-load step is in main (pull request 270, 9786017356, GitHub all green; the chain session, 25 December 21:22 UTC): merge that main first, then read the first load again.
2. Before S11's agent starts (paused): the first load of the joined code is read and stands in `shell-now.json` (written by hand with the script's own command, because the script refuses while S11
   is issued). Plan the budgets anew: S11's MINUS 1.8 kB was needed only while 2.0 kB were left; the late sign-in page is still wanted. Budgets in tui01-checks.mjs (`BUDGET`), the design's section 7,
   SPEC.md and plan.json (K6), S11's brief. Then `validate`, commit, `resume`.
3. The loop goes on with S11. The full verify of group 1 (`tui01-checks.mjs full TUI01S12`) comes after S12's review: 88 minutes on this machine.

## Known
- The first builder of S11a ran three connector tests against the local `erp_dev`: up to 3 plans `plan<hex>` and 3 tenants `kit<hex>` may lie there. Only this container's own database; harmless.
- No pull request is open for part B yet: it comes at the closing.

---

# TUI01, part A (the shared shell): hand-over for whoever goes on, 25 December 2026, 13:29 UTC. This part is current

Chain E goes on with this track on `claude/final-build-tui01-c-e` (a copy of chain C's branch, which is not written any more). Its account is back on Thursday 31 December 21:00 UTC.
Another chain works on a copy of it (COORDINATION.md section 2). The run of part A is finished and archived: no `takeover`; what is left is the merge below.
Read: CLAUDE.md, CHAIN.md ("A track session"), your chain's file, this part, `between-steps.md`. Below this part only "Traps" and the notes for part B still count.

## Closed (each built, independently reviewed, gate passed): 10 of 10

| Step | Built, review | |
|---|---|---|
| S01, S02 | fe2f54273, 1b9e5c782; b44afaf91, ff747d625 | the server's answer; the lock |
| S03, S04 | 689a28c2d, 8dee68c5a; 2f16d6157, 6f6ba70d8 | the frame; the client |
| merge of main f1fd90d20 | 1cc33ca42, 0753bcb72 | reviewed in halves: a28900920, 311d568d6 |
| S05 buttons and Ask | e2ecd0c1e, 0cf939ce4 | full verify exit 0, the third of three on the final code |
| Settings repair | 6c6024bf3, b872e7a28 | reviewed; navigation.spec.ts green in a browser |
| KINB9, the keeper's 66ed8d51b, test only | 70a6ced40 | take main's side at the merge |
| S06 Today | 696920ae3, 912676fcf | verify exit 0, the second of two; the first red only on billing-policies.test.ts:219 |
| S05b style build | b81266b9f, 6d80d726a | verify exit 0, the second of two; the first red only on billing-policies.test.ts:219 |
| S07 part A looked at | 832769313, efd6c2234 | verify exit 0 twice (builder, reviewer: 84,330 passed); whole browser suite 200 of 200 before the review, whose one screen change was tested by its own spec |
| S08 readings, S09 documents | 77a3aee4d; 867e95eee and its review | gates passed |
| merge of main 0f415bde3 (with pull requests 138, 220, 243) | e6bbf2762 | reviewed, approved for permissions and sign-in: `autobuild/archive/TUI01A/reports/TUI01-merge2.review.md`; how it was resolved: `autobuild/archive/TUI01A/MERGE2.md` |

## Where it stands

- **Part A is built and closed: 10 of 10 steps.** S08 (readings) and S09 (documents, reviewed) passed their gates on 25 December 2026. The run is in `autobuild/archive/TUI01A/` (never `TUI01`: that name marks the whole track merged); `autobuild/specs/TUI01/` stays for part B.
- The branch holds 996887cf2 (pull request 250 with main 495fd1887). The text for the pull request, with every reading, what is not met, what is not verified and every changed existing test, is `autobuild/archive/TUI01A/PULL_REQUEST.md`.

## Then

1. **Pull request 256 is in the lane** (chain E lands it). The merges for it are done, reviewed and pushed on 25 December 2026 (244 to 248, 250, 251, 254; `autobuild/archive/TUI01A/MERGE3.md`, the review `reports/TUI01-merge3.review.md` beside it). GitHub runs the whole verify and the browser suite. A red job on something this track touches is repaired by its cause; three failed rounds, then the chain session decides.
2. When it is in main: part B (sign-in and one's own account), a new plan, ids from TUI01S10; first the two-users repair between tabs (points 8, 17 of `between-steps.md`).

## Orders that bind this track

- 88: only TUI01 changes the shell. 418: TUI17's read-ahead in packages/runtime/src/nav/prefetch.ts and `ahead` on the block definition stay.
- 730: no suite is added to the acceptance core list. 685: the repository is public, no steps of an attack on an unrepaired fault in any file. 679: no URL.canParse.
- 603, 624: chain F's commit for sign-in's second step is not taken before its page is in main (point 25). 599: `ownerOf` comes from packages/runtime (point 26).
- 431, 574: the closed-workspace page waits for chain D's word (points 13, 23). 363: SCREEN_REFS (point 6). 250: list main's lost lines after a merge. 330: the form rule is in S09's brief.
- After part A, first: the two-users repair between tabs (points 8, 17).

## For the ready report

- For the pull request's list "not met" (ruled by the chain session, 25 December 10:32 UTC): "Closing the drawer does not give the keyboard focus back (in main before this track; repaired by TUI16 after it)". If the accessibility run of S08 reports it, it is this known fault: name it, do not repair it.
- Opening Today goes over `db.concurrent` (4) about three times; with limits enforced its reads would wait up to 2 s.
- A role the company made, without rights on tasks or deals: the server takes the blocks off Today, a sentence at the top says so.
- Not ours, for TUI05 (the builder): in the parameters of a block's event the value box is 18 px wide, because `w-full` wins over `w-32` and `w-40`; so before S05b too.
- S07's facts: the browser suite has 198 s left under its limit. "Owner" shows a raw id instead of a name in lists and on the detail page (`FieldValue` in @erp/blocks; not ours). A member with only a company-made role presses a row on Today and nothing opens: needs a change of the block contract or of who may open the template's detail pages (left). Button weight, white fields and icon sizes of @erp/ui changed for every track's screens; only the shell was looked at. `test:pwa` was not run on S07.
- Not verified: a real iPhone's safe area; real Stripe prices; `test:perf` since S05.

---

# TUI01: hand-over on 24 December 2026, about 21:20 UTC (chain C, branch `claude/final-build-tui01-c`)

This part was current until then; chain A's hand-over of the morning follows below it and is history except its "Traps" and part B.

**Why:** this container gives a green full `pnpm verify` too rarely (1 of 6 for S05), each time red in other files the step does not touch (`autobuild/archive/TUI01A/reports/TUI01-chance-reds.md`). By the keeper's rule no third run was started; a fresh container goes on.

## Where it stands
- Part A: S01 to S04 done. The merge of main f1fd90d20 is reviewed (both halves approved, `autobuild/archive/TUI01A/reports/TUI01-merge1-*.review.md`).
- **S05** is built and committed (e2ecd0c1e), its build gate passed. Its independent review is done: four problems found and repaired. The review's changes are NOT committed as code: they are `S05-review.wip.patch` here (with the report `TUI01S05.review.md` in it).
- What is missing for S05: one full `pnpm verify` with exit 0 on that code, then the line `Verify: exit 0` in the review report, with all three runs named (R1 and R2 red, the new one), then the gate.

## Next commands (not tried in this order; read what `ab.mjs` prints)
1. Set-up as in the chain's prompt; new Claude-Session line in `plan.json`; `node autobuild/ab.mjs takeover`.
2. `git apply autobuild/handoff/TUI01/S05-review.wip.patch`. Then `node autobuild/ab.mjs next`: it prints the review of S05 again. The review is done: start NO reviewer; run `pnpm verify` alone on the machine. If the keeper's repair of KINB9 is there, take it first, as its own commit.
3. Exit 0: add the line and the runs to the report, `node autobuild/ab.mjs gate --wait 540`.
4. Then, before S06, with `ab.mjs` between two steps: everything in `between-steps.md`. First `git am autobuild/handoff/TUI01/settings-back.wip.patch` (two approved commits, already on S05's code; 106 tests and the typecheck passed there; the review's change of S05 touches other files), then run `e2e/navigation.spec.ts` for it: no browser has seen that repair. Then the new step S05b (`TUI01S05b.brief.md`) into the plan, S07 depends on it; order 330 into S09's brief.
5. Then S06 to S09. Delete each patch here once it is applied.

## Not verified
The Settings repair in a real browser; `pnpm test:pwa` and `pnpm test:perf` on S05.

---

# TUI01: hand-over at chain A's pause of 24 December 2026

Pause: from about 08:30 UTC on 24 December until Tuesday 29 December 16:00 UTC (owner's 80 % rule, order 66; chain A's message of 07:11 UTC).
Branch `claude/final-build-tui01`. The state is `autobuild/state.json`, the plan `autobuild/plan.json`, briefs `autobuild/steps/`.

## Where it stands
- 4 of 9 steps of part A are done, reviewed and pushed: S01 server answer `me.shell`, S02 locks and `shell.module`, S03 frame, S04 client.
- All four steps are reviewed; the merge of main is NOT (see "Second stop" below). No agent is issued. The next step is S05 (main button and Ask; opus, high), not begun. `ab.mjs` is paused.
- S04: `pnpm verify` exit 0 (72,585 passed), shell 335.28 kB. In its review gate `apps/admin/test/page-data.test.tsx` failed 8 tests in the first run and
  passed in the second (another agent was using the machine at the time; the step does not touch that test).
- The right-to-left dialog repair as one commit for other tracks (orders 246, 252, 256): `65177944218422b56aa13be2183b597cff0c46c0`, independently reviewed,
  merged into this branch; its browser test passes here (5 of 5) and on main cc4631227 (5 of 5). `pnpm verify` was not run on that commit alone.
- Second stop, 24 December about 10:30 UTC (0.80 read). Main f1fd90d20 IS MERGED (`1cc33ca42`, `0753bcb72`, report `autobuild/archive/TUI01A/MERGE1.md` here): `pnpm verify` exit 0 (84,218
  passed), nine browser specs 32 passed, shell 332.32 kB. **THE MERGE IS NOT REVIEWED:** its reviewer was stopped before it gave a verdict.

## What comes next, in this order
1. While `ab.mjs` is paused:
   a. Independent review of the merge (Fable, high; permission and sign-in code, the client's gate, dropped lines): `git show --remerge-diff 1cc33ca42` and
      `git diff f1fd90d20 520c91500`. `merge1-review.wip.patch` here is the stopped reviewer's unfinished, unrun addition to one test; the next reviewer decides.
   b. Order 311 into the brief of S05: at 768 px with the sidebar shown, a page with a wide block scrolls sideways (162 to 256 px); likely cause
      `packages/ui/src/layout/app-shell.tsx:980` (`min-w-0` only without a sidebar). Repair, with a browser test: a block wider than the content column at 768 px
      with the sidebar open gives no sideways scroll of the document. Then `ab.mjs validate`, commit.
   c. Main moves on (a4e2d0ac0 and later): it is merged once more at closing, not before.
2. `node autobuild/ab.mjs resume`, then the loop: steps S05 to S09.
3. Closing as CHAIN.md step 6, with one difference: archive to `autobuild/archive/TUI01A/`, never `TUI01` (that name marks the whole track merged);
   keep `autobuild/specs/TUI01/` until part B closes. Pull request "Final build, TUI01 part A: the shared shell". TUI02, TUI04 and TUI10 wait for it.
4. Then part B (sign-in and one's own account): new plan, ids from TUI01S10.

## Traps
- Never change plan, briefs, rules or state while an agent is issued: the gate restores them and fails. Pause, run the gate, change, validate, commit, resume.
- `pnpm verify` takes 40 minutes here; the gate needs two calls of `--wait 570`.
- `docs/BUILD_REPORT.md` has two rows `test:split`: both are main's own, and `node tools/checks/report.mjs --extras` passes since the merge.
- The clone must not be shallow for `node tools/checks/frozen.mjs --reviewed`.
- Fable reviews only under 70 % of the account's weekly Fable usage; otherwise opus/high and a line in `autobuild/FABLE_OWED.md`.
- Not verified: a real iPhone's safe area; real Stripe prices. No real menu module is locked yet (only `domain` in Settings).

- A screen of a module sold apart must export `entry` in `apps/client/src/screens/`; by its address alone it is "Page not found" while locked.
- Open menus are not modal any more: the page behind can be scrolled with a mouse wheel.
- `.claude/agents/*.md` were regenerated with `ab.mjs agents`; do it again if a merge changes `autobuild/RULES.md`.

## Open, for the ready report and part B
- The staff shell's header: three controls under 44 px at phone width and a second `<main>` (order 231): part B.
- Notes and facts for part B: `autobuild/handoff/TUI01/`.

Resumes when chain A's account does (its check-in, "Track TUI01 check-in", is switched off and has to be switched on again), or when another chain takes the
track over on the board.

Part B, collected so far (besides the first cut, `docs/design/part-59-screens-first-cut.md`, "TUI01"): one answer to `SIGNIN_REQUIRED` for every page that keeps
what was typed; plain words for `NETWORK_NOT_ALLOWED`; a link from the sign-in policy page to `/settings/network`; the screen `/inbox?n=<id>`; keep
`<SignInNote />` in `views/login.tsx`, and change the start in `app.tsx` only once TUI19's is in main; the record page's header with `PageHeader`; "me" in the
builder's filter; the 24 px language switch in the phone header. To repair: a user with a second factor counts as signed in too early on the screen
(`apps/client/src/api.ts:313`). Changes to sign-in need an independent Fable review; no message may tell a stranger whether an address has an account.

## S22's first gate (1 January 2027, 01:28 UTC)

It failed without running a check: S22 had been issued before merges B5 and B6 and their reviews, so the gate took their repairs in protected files for the builder's and put the old versions back. The builder had changed none of them (`git diff --stat e29f6c9a1f 4c53387453`: readings and report only). The track session restored the files from HEAD, ran `ab.mjs takeover` and `next`, which guard the files as they are now, and put the same report back: the code is the same to the byte (`full-ok TUI01S22`). For the next track: a step that is issued before a merge needs `takeover` and `next` after it.

## After the closing

Two follow-ups for bundle 24, on top of bundle 23 (e54613e700): the company's sign-in on the picker asks
the hand-off anew at the press, and the network page offers no sign-out any more. What was read and what
was left: [FOLLOWUP.review.md](FOLLOWUP.review.md).
