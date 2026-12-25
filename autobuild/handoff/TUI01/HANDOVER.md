# TUI01: where it stands, 25 December 2026, 04:40 UTC (second container; this part is current)

- S01 to S05 done. S05 closed on a full verify with exit 0 (24 December, 2,461 s). The Settings repair and KINB9's repair (66ed8d51b) are applied.
- **S06** (Today) done: reviewed, no changes needed, full verify exit 0 (second of two runs), gate passed.
- **S05b** (style build) is built, full verify exit 0 (84,318 passed), build gate passed (b81266b9f). Its independent review started at 04:40 UTC. No autobuild/reports/TUI01S05b.review.md = the review is NOT done: `ab.mjs takeover --lean`, `next` prints it again. Attention: `next` deletes a review report that is in the tree when it issues a review afresh.
- Left by S05b: in the parameters of a block's event the value box is 18 px wide (`w-full` wins over `w-32` and `w-40`), before and after the step; a layout change, for S07 to look at.
- Every report needs a line that reads exactly `Verify: exit 0`, or the gate counts a failed attempt.
- Then S07, the merge of main with an independent review, S08, S09, closing. What to do between the steps: `between-steps.md`.
- Waits: the sign-in commit of chain F until its page is in main (point 25); the closed-workspace page until chain D's word (23). The account of chain C is full at about 05:30 UTC on 25 December and back on Tuesday 29 December 21:00 UTC: whoever goes on starts from the pushed head.
- S08 needs `.tmp/tui01-baseline.json`, which is not on this machine: point 14 there.

---

# TUI01: hand-over on 24 December 2026, about 21:20 UTC (chain C, branch `claude/final-build-tui01-c`)

This part was current until then; chain A's hand-over of the morning follows below it and is history except its "Traps" and part B.

**Why:** this container gives a green full `pnpm verify` too rarely (1 of 6 for S05), each time red in other files the step does not touch (`autobuild/reports/TUI01-chance-reds.md`). By the keeper's rule no third run was started; a fresh container goes on.

## Where it stands
- Part A: S01 to S04 done. The merge of main f1fd90d20 is reviewed (both halves approved, `autobuild/reports/TUI01-merge1-*.review.md`).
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
- Second stop, 24 December about 10:30 UTC (0.80 read). Main f1fd90d20 IS MERGED (`1cc33ca42`, `0753bcb72`, report `MERGE1.md` here): `pnpm verify` exit 0 (84,218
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
