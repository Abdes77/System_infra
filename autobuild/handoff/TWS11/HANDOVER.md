# TWS11 hand-over (ways into the knowledge base, part 45)

Written 25 December 2026, 02:15 UTC. Branch `claude/final-build-tws11`; everything finished is pushed. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`; plan `autobuild/plan.json` (read its notes 1 to 11); spec `autobuild/specs/TWS11/SPEC.md`; each step reads `autobuild/steps/TWS11-common.md`.

## Where it stands
- Done, reviewed, pushed (13 of 27): S01a, S01c, S01, S01b, S02, S03, S04, S04z, S05a, S05b, S05d, S05c, S06. Last review commit 5bdc82cea.
- **S07b: built, NOT gated, not reviewed.** Four full verifies on the old base were red (its own 5 ms limit twice, repaired by cause; then only `runSuite`; then only the clean-up of `isolation-probe.test.ts`; both repaired in main). On the merged tree: run 1 (02:55 UTC) exit 1 in 3,418 s, 112,969 passed, one red by chance (`profile.test.ts` line 153 found `555` in the random tenant id `…6a74d0af555b`; FINDINGS TWS11-S07b-7; TWS5's file, the keeper repairs it). Run 2 since 02:57, log `.tmp/TWS11S07b-verify-7.log`. The report `autobuild/reports/TWS11S07b.md` is missing until one ends with exit 0: the gate greps for that line. The chain session would let run 1 count (02:58 UTC); that needs the check in the plan changed in the open (`pause`, ruling named), never a false line.
- **Main is merged**: 6d5ba172d (3ba862cac) and 268a83246 (fccd63fb6). What was decided by hand: `docs/DECISIONS.md`, section "merge of main 3ba862cac". Nobody independent has read it yet: S07b's reviewer reads it too (the tenant export in `packages/server-admin/src/lifecycle/export.ts`, `storedPictureIds`, two tests of main's, a CONTRACT line).
- S06: not yet proven by a full run after its review; the same verify proves it.

## What comes next, in order
1. S07b: full verify on the merged tree, report, gate, independent review (with the merge), `pause`, gate.
2. Put S06b into the plan (see Owed) and build it. 3. S07, S10a, S08; S09, S09b, S09c, S10b; the screens S10c to S10f once TUI18 is in main; S11a, S11b; closing (CHAIN.md step 6).
- Nothing stops the run by itself. To change the plan or a brief: `pause` BEFORE the gate that closes a review, then edit, `replan`, `resume`, `next`.
- S10a: an agent that built or reviewed none of S01 to S05c. S11a: one that saw none of the work, starting with a holdout.
- S11b (acceptance) needs TWS5 S12 to S16 and TWS18 S14 to S16 in main. At 06:40 UTC: TWS5 had S15, S16 and the review of S14a open; TWS18 had S07, S11, S13b, S14, S14b, S15, S16 open; chain A pauses until 29 December. S11a may start and name the gap.

## Rulings of the chain session (24 December 2026) not yet built
- Finding TWS11-S05a-2 is a must for part 45: "a file event whose audience is narrower than before narrows EVERY fact that came from that file, in the same transaction, whatever version made it; a missing `audience` … never widens". Our side is built (S05d); the rest is TWS16's, (a) to (e) of the finding, and stays a must.
- For TWS16 (told to the chain session): in the same change that makes a file internal, narrow its facts (`narrowFileFacts` of `narrow.ts`) and give ALL its page rows another, non-null `content_hash`; always send `audience`; `contentHash` depends on the audience.
- Every review runs the step's tests, tries to break them, follows each change to all callers, lists what it ran and read. One that ran nothing on who may read which fact is done again.
- Screens (rulings of 14:54 and 14:56 UTC, they replace the older one): "a screen is built WITH its feature". Four steps of THIS track, on TUI18's knowledge page, after TUI18 is in main and main is merged here, no second page; copy nothing from its branch: S10c (tick box "own website"), S10d (public pages), S10e (questions), S10f (profile, origins, pictures; it also adds `knowledge.images.list`). Briefs in `autobuild/steps/`, in the plan since S06 closed (note 11). Before S10c is issued: read them against the names main has then; TUI18 not in main: `pause`, no builder.
- Do not wait idle for TUI18: go on with every other step. If all but the screens is closed first, tell the chain session: the server part may go into the lane as an early part (as TUI05 part A; keys off, Deploy line with its migrations); the track is "ready" only with the screens. TWS11's last part stands behind TUI18 in the lane.
- Commit and push after every closed step; this file is written again each time. No new scope.

## Merges of main
- The first is done (above). Next: before the screens (TUI18 in main) and at closing. For each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side. Lists keep both sides; `fingerprint` in `world.ts` is main's whole.
- Keeper's repairs 3 (orders 334, 362, 365) are NOT in main fccd63fb6: when they are, the restore's hooks have a step `before`; move the knowledge hook's part there as its row in FINDINGS says, keep a test of both orders (TWS11-S05d-1), tell the chain session. Until then change nothing in `restore.ts`.
- No table of ours needs an entry in `readFingerprint` (tenant tables come from the catalogue; `door_marks` names no tenant). TKNW2 is in main and works in the same folder: compare the briefs from S08 on with it; is migration 4549 still free (S08)?
- K1 was not measured on the merged code yet: `pnpm kpi:k1 --gate` at closing. `sql-isolation.test.ts` over 5 s: do not touch, tell the chain session.
- After S06b the special case of the pictures in `lifecycle/export.ts` and `storedPictureIds` go away: take main's file again.

- Next merge takes main f4948a84c or later (order 705): a list sorted by a time has a cursor in microseconds and refuses an old one (`invalid_cursor`); import `utcText` (`packages/records/src/store/get.ts`) and `afterSql` (`.../cursor.ts`) instead of own copies. Foreign commit carried: 43b7ef9c6, the same as main's.

## Owed
- `pnpm kpi:k1 --gate` on the merged code; the stronger-model reviews (Fable row below).
- TWS11-S06-1 and TWS11-S06-5 are OURS (ruling of 18:58 UTC, replaces the one of 18:57): step S06b, brief `TWS11S06b.md` beside this file; NOT in the plan yet. At the next pause (before the gate that closes S07b's review): copy it to `autobuild/steps/`, put the step before S07 (opus, high), take the procedure out of S10f (it becomes a screen only, with hide, show again and remove), and give S09c a line: a picture a person hid or removed after the point of a restore stays so.
- For the pull request: how large a staff export can grow by the website's pictures (at most 60 shown a website, plus hidden ones), and that another tenant's files cannot come in: the store builds the key from the exported tenant. The review did NOT plant that fault; plant it at closing (read by the row's `object_key`), see the test red, name it.
- Fable: the TWS11 row in `autobuild/FABLE_OWED.md` (S05a to S06); add each later step's commits.
- For TWS5, told to the chain session: TWS11-S05d-1 (`restore.ts` reads audit rows by the start of their transaction; before the first internal file).
- Told to others already: TWS5 places `public` facts after `website` (TWS11-S05a-1; TWS5 S14a does it); the `555` test (S05a-6, keeper); the half character pair in main's `crawl-job.ts` (board order 294, our commit 4ca1d7f2d).

## For the pull request, as it stands
- `Deploy:` migrations platform 4578 and tenant 4540 to 4543, 4545 to 4548 (S08 adds 4549), run in the normal way; no new paid resource; feature keys start off; TWS18's `SITES_SIGNING_KEY` is needed only when its door is used. HUMAN_TODO: nothing yet.

## Traps
- `packages/intake/test/plan-size.test.ts` "cut in under 2 s": red by its milliseconds alone is a known case (repair: claude/chain-d-repairs-2).
- Red by chance, known: the list "Unsteady" in `TWS11-common.md`; also `profile.test.ts` "writes the first profile" (`555` in random ids). A red verify is never written as passed: one row in FINDINGS, run again.
- Before a full verify or K1/K2 (rule since 16:30 UTC): prune (`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`) or rebuild, then `vacuum analyze`; CPU count and tenant count before and after stand beside the result. KINB9 red: which line (166: a missing answer, not time; board order 398). Rebuild the local `erp_test` (`.tmp/session/fresh-db.sh`, not in git: drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`). None after 23:15 UTC. One at a time.
- After a container restart: `pg_ctlcluster 16 main start`.
- The report needs a line that starts exactly `Verify: exit 0 in <n> s`.
- The pull request: titled `Final build, TWS11: <name>`; after "ready" no merge of main and no push until the chain session writes "at the head, merge main". Never merge it yourself.

## Commands
`node autobuild/ab.mjs takeover`, `next` (prints the agent to start), `gate --wait 540` after the agent, `status`; to change the plan: `pause "<why>"`, edit, `replan`, `resume`, `next`.
