# TWS11 hand-over (ways into the knowledge base, part 45)

## WHERE IT STANDS (1 January 2027, chain F; goes before everything below that says otherwise)

**RESTING by order 1343** (the usage left goes to what is needed to go live). It goes on from Tuesday 5 January 2027 (chains A, C, D) or Thursday 7 January, 13:00 UTC (chain F). Branch `claude/final-build-tws11-f`; chain session then `session_016RdqYhGuzd8qWTWriut11c`. Chain D's branch and draft pull request 293 stay as they are; the closing pull request of this branch replaces 293. This branch has no pull request. No check-in exists (the session was not allowed to set one), so somebody has to wake the session.

- **Done, reviewed, pushed: 20 of 28 steps**, up to S09c (`02e3817a53`, `d6a299423d` S09; `e02ca1b3f7`, `ff38e11439` S09c). Last whole verify: S08, exit 0 in 4,376 s, 175,998 tests. Main ac70546eec is merged, nothing newer.
- **S09d is OPEN: built, its review unfinished, NOT passed.** All of it is in the commit "TWS11S09d: wip". Typecheck, lint and check exit 0 on that tree. The wide line was green before the review's repairs (7,011 tests), not after them; no whole verify.

### Next step, in this order
1. New session: fetch, board, orders; `node autobuild/ab.mjs takeover`; set `branch` and the session line of `commit_trailer` in `autobuild/plan.json` when the branch or session is another; `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`; copy the scripts of `notes/` to `.tmp/session/`.
2. `ab.mjs resume`, `next`. It prints S09d's BUILD action again: **start no builder**, the build is there.
3. An independent reviewer finishes the review from `notes/S09d-review-unfinished.md` ("Still to do"): the wide line of the brief with `packages/server/test/isolation-jobs`, `packages/server/test/jobs` and `packages/server-admin/test/restore`; the twelve changed cases one by one; the random order with seed 1195, which was not traced (the test file was not kept).
4. The session: ONE whole verify (`STEP=TWS11S09d bash .tmp/session/verify-now.sh`, about 75 minutes), the line `Verify: exit 0 in <n> s` in place of `VERIFY-LINE: the session's` in `autobuild/reports/TWS11S09d.md`, and there a sentence on the review's six repairs, which the report does not name yet. Then `gate`, the formal review file by the same reviewer, `gate`.
5. Merge main at the next place between two steps (before S10b): far behind by then. Then S10b, the screens S10c to S10f, S11a, S11b, closing.

### Traps
- **Order 1263**: the whole verify only at S09d, S10d, S11a, S11b and the closing. The other steps get `Packages: exit 0 in <n> s` from `packages-now.sh`, which also finds users of a package under `tools/` by their imports.
- To change the plan or a brief: `pause` BEFORE the gate that closes a review, edit, `replan`, `resume`, `next`. `replan` commits by itself.
- The five test files repaired in S08 (`long.ts`, `request.test.ts`, `csv.test.ts`, `collect.slow.test.ts`, `door-marks.test.ts`) are repaired by the keeper too: main's version wins.
- Two runs that create local database roles at the same moment (lint and check, say) can fail; run them one after the other.
- S10b's new filter in its brief was never tried: try it once before the brief is issued. Its builder does not get `notes/S10a-review-findings.md`.
- `gone.ts` is protected in S09d; its rules are used by `archive-gone.ts`.

### Numbers taken
Tenant migrations 4545 to 4549 (4549 is the last). Findings TWS11-S08-1, -2; S09-1, -2; S09c-1 to -5; S09d-1 to -5. Open: S09-1 (a), S09-2, S09c-2, -3, -5, S09d-2 to -5.

### For the closing
- `Deploy:` tenant migrations 4545 to 4549; no new paid resource; feature keys start off; `SITES_DOMAIN` must also be set where the workers run (also into the row 12.TWS1-1 of `docs/HUMAN_TODO.md`).
- TWS1 is expected in main first: the closing merge makes `isOwnSite` (`packages/server/src/knowledge/own-site.ts`) also ask TWS1's `isOwnSite` in `sites/host.ts`. Keep our own check beside it: TWS1's does not turn names into punycode and throws when the database does not answer (review of S09; look at its state again then).
- The one Fable review before the merge: the TWS11 row of `autobuild/FABLE_OWED.md` (S09d's commits are still to be added).

## THE WAKE RULE (chain session, 25 December 2026, 05:19 UTC), for chain D's own session `01Mqro99hSRPHaixRZornZFd`
At the first wake after any stop of more than two hours, before any work:
1. `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`.
2. The track is claimed by another chain, or this branch or a copy of it (a name ending in -b, -e or -f) holds commits that are not yours: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait.
3. Only when the track is still chain D's and the branch is as you left it: go on from here, first merging `main` (3709b473e or later) between two steps, so before S06b is issued.

Written 30 December 2026, 20:40 UTC. Branch `claude/final-build-tws11`; everything finished is pushed. Chain session since 29 December: `session_01Mqro99bdfY6PbkSeyZdbo5`. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`, and section 23.2 of `autobuild/handoff/CHAIN_D.md` on `claude/youthful-faraday-hk8jed`; plan `autobuild/plan.json` (notes 1 to 12); each step reads `autobuild/steps/TWS11-common.md`.

## Where it stands
- **RESTING** (94 percent of the week) until the chain session wakes the track, Tuesday 5 January 2027, 21:03 UTC, with main's newest id. Run paused, no step issued, nothing unfinished. The hourly check-in `trig_01S4T34iqwUC896pmya7MYak` is off: switch it on again (`18 * * * *`).
- **On waking**: fetch, board (a claim of TWS11?), orders. Merge main BEFORE `resume` (`pnpm install`; `autobuild/plan.json` and `state.json` stay ours: `git checkout HEAD -- ...`; then `git diff --stat origin/main -- autobuild/archive` must be empty: git once wrote ours into another track's archive). `archive.test.ts`: main's version when 332 is in, else the standing clock also at `past` and `over(7, 0)`. Then S08.
- S10a: first reading of KWS16 69.4 % right, 12.5 % wrong. S10b tunes on the odd sites only (its brief); the review's findings in `notes/S10a-review-findings.md` are not for its builder. `notes/` also holds the session's scripts (copy them to `.tmp/session/` when that is gone).
- Done and reviewed (17 of 27): M1, S05a, S05b, S05d, S05c, S06, S07b, S06b, S07, S10a. Main 44b7b2e62c is in; whole run on both: exit 0 in 5,051 s, 174,376 tests, on c07c6c8573.
- `profile.ts` (TWS5's) has two additions by the chain session's ruling, for S07 only. Never change a file of TWS5 or TWS18 without asking first.
- The screens S10c to S10f can be built: TUI18's page is in main under the names the briefs give.
- **The way of a step now**: build; independent review of the working tree (report first to `.tmp/session/`); ONE whole run by the session over both (`.tmp/session/verify-now.sh`, or GitHub's on draft pull request 293 when the lane needs no machines); the line `Verify:` into the report; `gate`; the same reviewer writes the formal review file; `gate`. Push with `.tmp/session/push-quiet.sh`: it cancels the run on 293 that a push starts. Merge main only between two steps (`pause` before the gate that closes the review).

## What comes next, in order
1. S08; S09 (holds S09b), S09c (items 5 and 6: pictures after a restore, TWS11-S07-4), S10b; the screens S10c to S10f once TUI18 is in main (blocks first, part-60.md section 11); S11a, S11b (TWS5 and TWS18 are in main); closing (CHAIN.md step 6). Small steps of one package may be built and reviewed as one.
- To change the plan or a brief: `pause` BEFORE the gate that closes a review, then edit, `replan`, `resume`, `next`.
- S11a: one that saw none of the work, starting with a holdout.

## Rulings of the chain session (24 December 2026) not yet built
- Finding TWS11-S05a-2 is a must for part 45: "a file event whose audience is narrower than before narrows EVERY fact that came from that file, in the same transaction, whatever version made it; a missing `audience` … never widens". Our side is built (S05d); the rest is TWS16's, (a) to (e) of the finding, and stays a must.
- For TWS16 (told to the chain session): in the same change that makes a file internal, narrow its facts (`narrowFileFacts` of `narrow.ts`) and give ALL its page rows another, non-null `content_hash`; always send `audience`; `contentHash` depends on the audience.
- Every review runs the step's tests, tries to break them, follows each change to all callers, lists what it ran and read. One that ran nothing on who may read which fact is done again.
- Screens (rulings of 14:54 and 14:56 UTC, they replace the older one): "a screen is built WITH its feature". Four steps of THIS track, on TUI18's knowledge page, after TUI18 is in main and main is merged here, no second page; copy nothing from its branch: S10c (tick box "own website"), S10d (public pages), S10e (questions), S10f (profile, origins, pictures). Briefs in `autobuild/steps/`, in the plan since S06 closed (note 11). Before S10c is issued: read them against the names main has then; TUI18 not in main: `pause`, no builder.
- Do not wait idle for TUI18: go on with every other step. If all but the screens is closed first, tell the chain session: the server part may go into the lane as an early part (as TUI05 part A; keys off, Deploy line with its migrations); the track is "ready" only with the screens. TWS11's last part stands behind TUI18 in the lane.

## Merges of main
- The first is done (above). Next: before the screens (TUI18 in main) and at closing. For each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side. Lists keep both sides; `fingerprint` in `world.ts` is main's whole.
- The hook `knowledge.audience`: main's `knowledgeInForce` with our two repairs (a fact without a live row asks the audit log; ids as text). K1 again at closing.
- No table of ours needs an entry in `readFingerprint` (tenant tables come from the catalogue; `door_marks` names no tenant). TKNW2 is in main and works in the same folder: compare the briefs from S08 on with it; is migration 4549 still free (S08)?
- K1 on the merged code (25 December, 04:47 UTC): `pnpm kpi:k1 --gate` exit 0 in 351 s; tenants after 177, 0 leaks in 3,869 cases, tables 132 of 132. Again at closing. `sql-isolation.test.ts` over 5 s: do not touch, tell the chain session.

- `test:e2e` floor is main's. Order 705: a list sorted by a time has a cursor in microseconds and refuses an old one (`invalid_cursor`); import `utcText` (`packages/records/src/store/get.ts`) and `afterSql` (`.../cursor.ts`) instead of own copies.

## Owed
- The stronger-model reviews (Fable row below).
- TWS11-S06-1, S06-5 and S07b-8 are S06b's. Ruling of the chain session, 25 December 04:43 UTC, in S06b's brief (item 9): TWS11-S07b-9 is closed there (private facts about a person refused in EVERY category); S07b-10 stays refused (union membership is a special kind of personal data), a firm's own membership of a trade body stays stored, with a test.
- For the pull request: how large a staff export can grow by the website's pictures (at most 60 shown a website, plus hidden ones), and that another tenant's files cannot come in: the store builds the key from the exported tenant. Planted by S07b's review (bytes read by the row's `object_key`): "archives the pictures of the website with their bytes, hidden ones too" in `export-delete.test.ts` goes red. S06b changes that place: plant it again there.
- Fable: the TWS11 row in `autobuild/FABLE_OWED.md` (S05a to S07b); add each later step's commits.
- Told to others already: TWS5 places `public` facts after `website` (TWS11-S05a-1; TWS5 S14a does it); the `555` test (S05a-6, keeper); the half character pair in main's `crawl-job.ts` (board order 294, our commit 4ca1d7f2d).

## For the pull request, as it stands
- `Deploy:` tenant migrations 4545 to 4548 (S08 adds 4549), run in the normal way; no new paid resource; feature keys start off; TWS18's `SITES_SIGNING_KEY` is needed only when its door is used. HUMAN_TODO: nothing yet.

## Traps
- `packages/intake/test/plan-size.test.ts` "cut in under 2 s": red by its milliseconds alone is a known case (repair: claude/chain-d-repairs-2).
- Red by chance, known: the list "Unsteady" in `TWS11-common.md`; also `profile.test.ts` "writes the first profile" (`555` in random ids). A red verify is never written as passed: one row in FINDINGS, run again.
- Before a full verify or K1/K2 (rule since 16:30 UTC): prune (`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`) or rebuild, then `vacuum analyze`; CPU count and tenant count before and after stand beside the result. KINB9 red: which line (166: a missing answer, not time; board order 398). Rebuild the local `erp_test` (`.tmp/session/fresh-db.sh`, not in git: drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`). None after 23:15 UTC. One at a time.
- After a container restart: `pg_ctlcluster 16 main start`.
- The report needs a line that starts exactly `Verify: exit 0 in <n> s`.
- The pull request: titled `Final build, TWS11: <name>`; after "ready" no merge of main and no push until the chain session writes "at the head, merge main". Never merge it yourself.

## Commands
`node autobuild/ab.mjs takeover`, `next` (prints the agent to start), `gate --wait 540` after the agent, `status`; to change the plan: `pause "<why>"`, edit, `replan`, `resume`, `next`.
