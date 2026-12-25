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
- The branch holds main 0f415bde3. The text for the pull request, with every reading, what is not met, what is not verified and every changed existing test, is `autobuild/archive/TUI01A/PULL_REQUEST.md`.

## Then

1. The chain session of chain E puts the pull request in the lane (the track opens none). It says which main to merge one place before our turn.
2. At that merge (tried against 1a94b9df1, pull request 247 included): conflicts in `apps/client/src/router.tsx`, `apps/client/test/page-data-settings.test.tsx`, `packages/blocks/src/blocks/list/Component.tsx`, and in the generated or shared documents (`autobuild/FINDINGS.md`, `autobuild/kpi.json`, `docs/ARCHITECTURE.md`, `docs/KPI_LOG.md`, `docs/acceptance/suites.json`, `tools/accept/suites.json`: rules 4, 5 and 8 of CHAIN.md; the browser floor takes the larger number, then the suite). A screen main added as a route in `router.tsx` becomes a file in `apps/client/src/screens/`; a Settings entry gets its line with `registerShellEntries`, with the same feature and right. Independent review of what touches permissions or sign-in: on Opus while the account is over 70 percent of its Fable usage, with a line in `autobuild/FABLE_OWED.md`.
3. After it: typecheck, lint, check, the tests of the changed packages, `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, `pnpm bundle:report` (limit 350 kB; about 342 expected) and the reading into the pull request's text; push; tell the chain session the head.
4. When it is in main: part B (sign-in and one's own account), a new plan, ids from TUI01S10; first the two-users repair between tabs (points 8, 17 of `between-steps.md`).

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
