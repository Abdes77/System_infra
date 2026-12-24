# TWS11 hand-over (ways into the knowledge base, part 45)

Written 24 December 2026, 18:58 UTC. Branch `claude/final-build-tws11`; everything finished is pushed. Rules: `autobuild/CHAIN.md`, `CHAIN_D.md`; plan `autobuild/plan.json` (read its notes 1 to 11); spec `autobuild/specs/TWS11/SPEC.md`; each step reads `autobuild/steps/TWS11-common.md`.

## Where it stands
- Done, reviewed, pushed (13 of 27): S01a, S01c, S01, S01b, S02, S03, S04, S04z, S05a, S05b, S05d, S05c, S06. Last review commit 5bdc82cea.
- Issued: S07b (build, attempt 1), a builder is on it. Saved unfinished in ccaf32e80 (22:25 UTC): two full verifies red on its own 5 ms limit in `people.test.ts`; not gated, not reviewed. An open step's state is committed at least every hour (`git commit --only <its files>`, never `state.json`).
- Last full `pnpm verify`: S06, exit 0 in 2,252 s, before its review (which changed `brand-pictures.ts`, the staff export and tests; the gate's checks ran on those). **S06: not yet proven by a full run after its review**; S07b's run proves it only when green on a pruned or rebuilt database.

## What comes next, in order
1. S07b: gate, independent review, gate.
2. S07, S10a, S08; then **merge main** (below); S09, S09b, S09c, S10b; the screens S10c to S10f once TUI18 is in main; S11a, S11b; closing (CHAIN.md step 6).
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

## Merge of main (before S09, between two steps, a real merge commit)
- Main was cc4631227 at 07:22. TKNW2 is in it and works in the same folder: compare the briefs from S09 on with it; is migration 4549 still free (S08)?
- For each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side: explain in the merge note or put back.
- Keeper's repairs 3 (orders 334, 362, 365): when in main, the restore's hooks have a step `before`; move the knowledge hook's part there as the row in FINDINGS on that branch says, keep a test of both orders (TWS11-S05d-1), tell the chain session. Until then change nothing in `restore.ts`.
- `tools/kpi/test/{kpi.test.ts,sample.vitest.config.mjs}` (cherry-picked 43b7ef9c6) must be identical to main's after the merge.
- PR 184: a platform or auth table with `tenant_id`, `organization_id` or `reference_id` needs a line in `readFingerprint` or a reason in `NOT_COMPARED`. Main 72a6fb265 has it: every table of ours that names a tenant, picture rows included, gets its entry at the merge.
- `fingerprint` in `packages/server/test/isolation/world.ts` is main's, whole; add only our fixtures. `tools/contract-frozen.json`, the CONTRACT lines of `docs/DECISIONS.md` and every shared list keep both sides.
- Tests that call audit or schedule procedures need `calendarBusy`; a fake that is closed gives the shared one back; `sender_proven` and `leadIsTheirs()` decide for a lead, never an e-mail address; sign-in mail goes through `afterAnswer()`.
- The lint rule for floating promises holds everywhere: repair, never silence. `pnpm check` fails when a test named in `docs/security/findings.json` is gone.
- Red on main, not ours: `tools/checks/report.mjs`, line `kpi:k1:selftest`. `sql-isolation.test.ts` over 5 s: do not touch, tell the chain session. `pnpm kpi:k1` only with `--gate`.
- Main moved the tenant export to `packages/server-admin/src/lifecycle/export.ts`. After S06b nothing of ours is in the old file; take main's.

## Owed
- TWS11-S06-1 and TWS11-S06-5 are OURS (ruling of 18:58 UTC, replaces the one of 18:57): step S06b, brief `TWS11S06b.md` beside this file; NOT in the plan yet. At the next pause (before the gate that closes S07b's review): copy it to `autobuild/steps/`, put the step before S07 (opus, high), take the procedure out of S10f (it becomes a screen only, with hide, show again and remove), and give S09c a line: a picture a person hid or removed after the point of a restore stays so.
- For the pull request: how large a staff export can grow by the website's pictures (at most 60 shown a website, plus hidden ones), and that another tenant's files cannot come in: the store builds the key from the exported tenant. The review did NOT plant that fault; plant it at closing (read by the row's `object_key`), see the test red, name it.
- Fable: the TWS11 row in `autobuild/FABLE_OWED.md` (S05a to S06); add each later step's commits.
- For TWS5, told to the chain session: TWS11-S05d-1 (`restore.ts` reads audit rows by the start of their transaction; before the first internal file).
- Told to others already: TWS5 places `public` facts after `website` (TWS11-S05a-1; TWS5 S14a does it); the `555` test (S05a-6, keeper); the half character pair in main's `crawl-job.ts` (board order 294, our commit 4ca1d7f2d).

## Traps
- Red by chance, known: the list "Unsteady" in `TWS11-common.md`; also `profile.test.ts` "writes the first profile" (`555` in random ids). A red verify is never written as passed: one row in FINDINGS, run again.
- Before a full verify or K1/K2 (rule since 16:30 UTC): prune (`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`) or rebuild, then `vacuum analyze`; CPU count and tenant count before and after stand beside the result. KINB9 red: which line (166: a missing answer, not time; board order 398). Rebuild the local `erp_test` (`.tmp/session/fresh-db.sh`, not in git: drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`). None after 23:15 UTC. One at a time.
- After a container restart: `pg_ctlcluster 16 main start`.
- The report needs a line that starts exactly `Verify: exit 0 in <n> s`.
- The pull request: titled `Final build, TWS11: <name>`; after "ready" no merge of main and no push until the chain session writes "at the head, merge main". Never merge it yourself.

## Commands
`node autobuild/ab.mjs takeover`, `next` (prints the agent to start), `gate --wait 540` after the agent, `status`; to change the plan: `pause "<why>"`, edit, `replan`, `resume`, `next`.
