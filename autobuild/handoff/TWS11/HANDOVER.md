# TWS11 hand-over (ways into the knowledge base, part 45)

## THE WAKE RULE (chain session, 25 December 2026, 05:19 UTC), for chain D's own session `01Mqro99hSRPHaixRZornZFd`
At the first wake after any stop of more than two hours, before any work:
1. `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`.
2. The track is claimed by another chain, or this branch or a copy of it (a name ending in -b, -e or -f) holds commits that are not yours: do nothing, change nothing, push nothing; send the chain session two lines (what you saw) and wait.
3. Only when the track is still chain D's and the branch is as you left it: go on from here, first merging `main` (3709b473e or later) between two steps, so before S06b is issued.

Written 25 December 2026, 07:20 UTC. Branch `claude/final-build-tws11`; everything finished is pushed. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`; plan `autobuild/plan.json` (read its notes 1 to 12); spec `autobuild/specs/TWS11/SPEC.md`; each step reads `autobuild/steps/TWS11-common.md`.

## Where it stands
- Done, reviewed, pushed (14 of 28): S01a, S01c, S01, S01b, S02, S03, S04, S04z, S05a, S05b, S05d, S05c, S06, S07b. Last review commit 7730c4efd. **S06b is issued (07:20 UTC), its builder runs.**
- S07b closed 04:40 UTC. Full verify on the merged tree: exit 0 in 3,498 s, 112,970 passed (975e2a4a8); it proves S06 too. Its review then repaired `people.ts` (six kinds of private facts that were stored, missed writings of personal numbers) and its tests; the gate's checks ran on that. **The repairs of S07b's review are not yet proven by a full run**: S06b's run does it.
- **Main is merged**: 6d5ba172d (3ba862cac) and 268a83246 (fccd63fb6). Decided by hand: `docs/DECISIONS.md`, section "merge of main 3ba862cac". S07b's reviewer read the points decided by hand (export with six planted faults, one of them "bytes by `object_key`"; the two tests of main's; the door list; the CONTRACT line) and found them right; not every resolved file.

## What comes next, in order
1. **S06b** (plan and brief are ready, `autobuild/steps/TWS11S06b.md`): `node autobuild/ab.mjs takeover --lean`, `next`, start the builder it prints (opus, high). One full verify, about 3,500 s, alone on the machine.
2. S07, S10a, S08; S09, S09b, S09c, S10b; the screens S10c to S10f once TUI18 is in main (merge main first); S11a, S11b; closing (CHAIN.md step 6).
- Nothing stops the run by itself. To change the plan or a brief: `pause` BEFORE the gate that closes a review, then edit, `replan`, `resume`, `next`.
- S10a: an agent that built or reviewed none of S01 to S05c. S11a: one that saw none of the work, starting with a holdout.
- S11b (acceptance) needs TWS5 S12 to S16 and TWS18 S14 to S16 in main. At 06:40 UTC: TWS5 had S15, S16 and the review of S14a open; TWS18 had S07, S11, S13b, S14, S14b, S15, S16 open; chain A pauses until 29 December. S11a may start and name the gap.

## Rulings of the chain session (24 December 2026) not yet built
- Finding TWS11-S05a-2 is a must for part 45: "a file event whose audience is narrower than before narrows EVERY fact that came from that file, in the same transaction, whatever version made it; a missing `audience` … never widens". Our side is built (S05d); the rest is TWS16's, (a) to (e) of the finding, and stays a must.
- For TWS16 (told to the chain session): in the same change that makes a file internal, narrow its facts (`narrowFileFacts` of `narrow.ts`) and give ALL its page rows another, non-null `content_hash`; always send `audience`; `contentHash` depends on the audience.
- Every review runs the step's tests, tries to break them, follows each change to all callers, lists what it ran and read. One that ran nothing on who may read which fact is done again.
- Screens (rulings of 14:54 and 14:56 UTC, they replace the older one): "a screen is built WITH its feature". Four steps of THIS track, on TUI18's knowledge page, after TUI18 is in main and main is merged here, no second page; copy nothing from its branch: S10c (tick box "own website"), S10d (public pages), S10e (questions), S10f (profile, origins, pictures). Briefs in `autobuild/steps/`, in the plan since S06 closed (note 11). Before S10c is issued: read them against the names main has then; TUI18 not in main: `pause`, no builder.
- Do not wait idle for TUI18: go on with every other step. If all but the screens is closed first, tell the chain session: the server part may go into the lane as an early part (as TUI05 part A; keys off, Deploy line with its migrations); the track is "ready" only with the screens. TWS11's last part stands behind TUI18 in the lane.

## Merges of main
- The first is done (above). Next: before the screens (TUI18 in main) and at closing. For each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side. Lists keep both sides; `fingerprint` in `world.ts` is main's whole.
- Third merge 7fa008bda (main 9d38f8b31, 07:20 UTC): the hook `knowledge.audience` reads in `before` now (TWS11-S05d-1 repaired; TWS5's `restore.ts` changed for it, chain E's `STRADDLE_MS` on its branch must give way at the next join); `knowledge_profile` in `EMPTY_FORMS`; the AI quota of the month in `extract.ts`. Two independent reviews of the hook: repairs f9b4af34c and the commit after it (an internal fact came back public over two and three restores). NOT YET READ BY ANOTHER: the second repair (`extract.ts`, `restore.ts`); S06b's reviewer reads it. No full verify on this merge yet: S06b's is it. K1 again at closing.
- No table of ours needs an entry in `readFingerprint` (tenant tables come from the catalogue; `door_marks` names no tenant). TKNW2 is in main and works in the same folder: compare the briefs from S08 on with it; is migration 4549 still free (S08)?
- K1 on the merged code (25 December, 04:47 UTC): `pnpm kpi:k1 --gate` exit 0 in 351 s; tenants after 177, 0 leaks in 3,869 cases, tables 132 of 132. Again at closing. `sql-isolation.test.ts` over 5 s: do not touch, tell the chain session.
- After S06b the special case of the pictures in `lifecycle/export.ts` and `storedPictureIds` go away: take main's file again.

- `test:e2e` floor is 199. Order 807: TWS18's code is final on `claude/final-build-tws18-e` 49014a774. Order 705: a list sorted by a time has a cursor in microseconds and refuses an old one (`invalid_cursor`); import `utcText` (`packages/records/src/store/get.ts`) and `afterSql` (`.../cursor.ts`) instead of own copies. Foreign commits carried: 43b7ef9c6 (the same as main's) and the change of 54f9f67c7 in `profile.test.ts` (TWS5's; it comes with TWS5).

## Owed
- The stronger-model reviews (Fable row below).
- TWS11-S06-1, S06-5 and S07b-8 are S06b's. Ruling of the chain session, 25 December 04:43 UTC, in S06b's brief (item 9): TWS11-S07b-9 is closed there (private facts about a person refused in EVERY category); S07b-10 stays refused (union membership is a special kind of personal data), a firm's own membership of a trade body stays stored, with a test.
- For the pull request: how large a staff export can grow by the website's pictures (at most 60 shown a website, plus hidden ones), and that another tenant's files cannot come in: the store builds the key from the exported tenant. Planted by S07b's review (bytes read by the row's `object_key`): "archives the pictures of the website with their bytes, hidden ones too" in `export-delete.test.ts` goes red. S06b changes that place: plant it again there.
- Fable: the TWS11 row in `autobuild/FABLE_OWED.md` (S05a to S07b); add each later step's commits.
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
