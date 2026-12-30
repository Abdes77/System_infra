# TINB4: hand-over (keep current; faults not repaired in main: number, area, severity only, the repository is public)

Branch `claude/final-build-tinb4-e-f` (chain F, copy of chain E's `claude/final-build-tinb4-e`; push to neither of the older two). The state is `autobuild/state.json`; the order of work is `autobuild/plan.json`; `autobuild/ORCHESTRATOR.md` is the loop, `autobuild/CHAIN_F.md` (branch `claude/compassionate-lovelace-r7jxjf`) the chain's rules.

## 29 December 2026, 20:35 UTC: chain A has the track (this section wins over the older notes)
- Branch `claude/final-build-tinb4-e-f-a` (push only here), chain session `session_016VpDmofqeEMTHahKnhzyj4`, check-in `trig_01P1cPKEBdK54t2o34kumEiN`.
- Done: S08i with its gate (19 of 23); main 44bf6a0d12 and then main 3e7bada168 merged, the second reviewed blind (`autobuild/reports/TINB4mergemain3.review.md`), its findings R1 to R3 repaired (`TINB4mergemain3.repair.md`); the corrected briefs and plan of `next/` applied; commit 6aaa9b1a4 (CRM import profiles) was already in the tree.
- The full verify of the merge: exit 0 in 7,008 s (144,355 passed); the repairs' own tests: 6,701 passed. Then S08g, S08j, S09, S10, S11, the closing. Main is merged once more only at the closing.
- 30 December, 00:25 UTC: S08g is built, reviewed and repaired (in the branch); its gate waits for a full verify (one was discarded: another tree had migrated its database). `TINB4-merge4-S08j.bundle` holds, on top of ffe2278ad3 and main 13d894911d: the third merge of main (reviewed, PASS), S08j widened , built and reviewed (holds), the plan for GitHub's run (order 1031). `git fetch autobuild/handoff/TINB4/TINB4-merge4-S08j.bundle HEAD`. One clean full verify (runs 1 and 2 red only in tests of main, all repaired in the bundle, test-only; run 3 since 03:55 UTC on 9148a4e8af in a worktree) covers S08g, the merge and S08j; then S08g's gate, the merge of the bundle's head, replan, S08j's gate, S09.
- 30 December, 05:50 UTC: shared runs 1 to 3 were red only in tests of main (each repaired or recorded); run 4 since 05:28 UTC on 41e1fa3bda (= the bundle's head 9148a4e8af and one FINDINGS line). Red again: merge main, draft pull request, GitHub's run (order 1031). `TINB4S09.draft.patch` is S09's draft on 41e1fa3bda, written by reading only, **never run**: first typecheck, then `inbox/ai/dead-run.test.ts`, `part-36.test.ts`, `isolation/inbox.test.ts -t "TINB4 attack"`. Decided: S08i-8 is medium (F-TINB4-1); S08i-3 stays open; S08j-1 only the time of the last message in the lead list is hidden.
- 30 December, 07:15 UTC: run 4 red too (four 5 s limits of main's tests; the container was 30 to 60 percent slower in one window). Four red runs is the limit, so the same run is not repeated. Main b7b7de539b is merged (d2d9bbe429, the bundle's head; needs origin/main; 21,409 tests green; its blind review is running). Plan, S09 on top with its review, then ONE whole run (local, or GitHub's on a draft pull request) for S08g, both merges, S08j and S09 (order 1031, steps of one package).
- **30 December, 14:50 UTC (wins over the lines above and below):** S08g is closed (20 of 24). The whole run is green on 069ba9b5d9 (exit 0 in 4,867 s, 163,378 passed); that tree is on this branch now, so the bundle is gone. S08j and S09 are built, reviewed (`TINB4S08j.review.md`, `TINB4S09.review.md`) and hold their `Verify:` line: when `next` issues them, put the reports back from git (the tool deletes them) and run the gate; nothing is built or reviewed anew. S11's documents are in the tree, reviewed and corrected; the places `TINB4S10-READING` wait for S10. Then: main once more (it has moved: TADY, bundle 15), S10 with GitHub's run on a draft pull request (order 1031), S11's gate, the closing. TEVL2 was told S09's head.
- No agent runs any vitest or `tools/verify.mjs` in a second worktree while a verify runs: both change the shared databases.
- Nobody but the session waits for a full verify (`START_29DEC.md`, last section; `TINB4-common.md` section 1). It takes about two hours on this container.

## To go on
1. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`; `git fetch --unshallow origin` where shallow, `git fetch origin main`.
2. Same session: `node autobuild/ab.mjs start`. Another session: `takeover --lean` first. Do what it prints.
3. If a build would escalate to Fable (attempt 3), start it on Opus: `COORDINATION.md` section 13.

## HISTORY, all done: state on 25 December 2026, 20:45 UTC (chain F; the account opens again Thursday 31 December, 13:00 UTC)

<!-- S08I -->
- **S08i** (built, 86858b625): its review is in work. WIP, not reviewed: `TINB4S08i.review.patch` holds the first and the second reviewer's repairs, made against the tree of 308991f96. If `state.json` does not say done: `git apply --binary` it when the tree lacks it, then a review agent on Opus finishes. **Read `TINB4S08i.review-note.md` first:** the full verify of 25 December ended red (two files, both green alone; one is this track's `leads/unconfirmed-facts.test.ts`, cause unknown), and the four files `unsent-meeting`, `lost-turn`, `stranger-in-thread`, `visitor-bookings` took 48.3 s of 45. Find the cause, make the set-up cheaper, a new full verify, the report with its `Verify:` line, then the gate.
<!-- /S08I -->
- **The merge of main 44bf6a0d1 is resolved, repaired and passed its independent review by reading; no test of it has run.** It is not in the branch: `TINB4-merge.bundle` holds it (head 54eb6efdb, on a temporary base 1b8411cbb = 308991f96 with the first reviewer's patch). Its review is `TINB4mergemain2.review.md`, its report is in it (`autobuild/reports/TINB4mergemain2.md`, with the list of tests to run).
  Right after S08i closes, before S08g:
  1. `git fetch autobuild/handoff/TINB4/TINB4-merge.bundle HEAD` (needs `origin/main`), then `git merge --no-commit --no-ff 44bf6a0d1`, take the tree of 54eb6efdb for every file, and put on top what S08i's review changed after 1b8411cbb (`git diff 1b8411cbb <S08i head> -- . ':!autobuild'`, three-way; `autobuild/` files of this run: ours). `send/job.ts`: main has the same repair of the held message as S08i's review took over; keep one.
  2. `pnpm install`, databases anew; formatter; typecheck, lint, check; the tests of the report's list, first `inbox/leads/{merge,write}`, `jobs/accounts`, `server-admin/test/restore/inbox-leads`, `records/test/history/command-id`; K1 and K2; one full verify. A builder on Opus repairs, the reviewer reads what the repairs changed.
  3. Two lines in `autobuild/FINDINGS.md`: F-TINB4-mergemain-6 (low, open) covers every merge suggestion open at the restore point, not only a merge in its first two steps; F-TINB4-mergemain-7 (inbox, merge of leads of a shut account, low, open). File the review in `autobuild/reports/`.
- **Then the briefs:** copy `next/TINB4*.md` to `autobuild/steps/`, append the two lines of `next/DECISIONS-lines.md` to `docs/DECISIONS.md`, `node autobuild/handoff/TINB4/next/update-plan.mjs`, `node autobuild/ab.mjs replan`. They are checked against main 44bf6a0d1 (`next/NOTES.md`), hold S08j, and replace the two `draft-*` files, which are then deleted.
- Order: S08i, the merge, S08g, S08j, S09, S10, S11, closing.

## Steps left (details)
- S08g: its brief still needs one addition when S08i closes: the notice about a stranger's emergency gets a text of its own from the catalog (F-TINB4-S08f-6), and the test that pins the text, `packages/server/test/schedule/calendars-flow.test.ts`, is changed in the same commit (take that file out of the step's `protect`).
- S08g: storage limit of files from outside, and the notice's own text (F-TINB4-S08f-6).
- S08j: `unconfirmed: null` for a caller who may not read the messages (TEVL2-merge2-5).
- S09: attack cases, permission matrix, the blind whole-track review. Its builder also gets F-TINB4-S08i-2 and -3 (low, inbox).
- S10 (acceptance), S11 (documents), the closing.

How this session worked, beside `ORCHESTRATOR.md`:
- **A step's gate refuses any change to a brief or to the plan.** Between steps: when a gate has just issued the next step and no agent was started, `git checkout -- autobuild/state.json`, change plan and briefs, `node autobuild/ab.mjs replan`.
- **Reviews are blind.** The prompt ends the diff with `-- . ':!autobuild'` and forbids the builder's report, `FINDINGS.md` and this folder until the reviewer's own findings are written down.
- **No Fable agent while the account is over 70 percent** (orders 871, 872). The plan names Fable for S08j and S09 (permissions, isolation): over 70 percent the review runs on Opus at high and gets a line in `autobuild/FABLE_OWED.TINB4.md`. S08e and S08f had theirs on Fable. Builders never run on Fable.
- The full verify takes 2,050 to 2,650 s here. Red only at KINB9's time limit, or only in the clean-up hook of `packages/db/test/isolation-probe.test.ts`: run it again on the idle machine and name both.
- Chain session: `session_016RdqYhGuzd8qWTWriut11c` (chain F). Chain E's, `session_01LiNex3EWvEKm6pVDSwp3dq` (away until 31 December), has the details of the open faults F-TINB4-S08d-3, -S08e-*, -S08f-*, -S08i-2, -S08i-3 by message; ask it for them, they are not in the repository.
- The hourly check-in is `trig_01NecZCQ4wTPHNnKgy66r8H5` of session_016RdqYkkaU3bgKjbv57uUch, minute 23.
- When S09 is reviewed: send the head at once, chain F's TEVL2 waits. Send every change of `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` or `ReplyContext`.

## The merge of main (at closing, by a builder on Opus, with an independent review)
- TUI17 (226) meets this branch in `contract/inbox.ts`, `inbox/ai/drafts.ts`, `inbox/leads.ts`, `procedures/inbox.ts`. `senderProven`: keep BOTH restrictions (ours: staged, outbound, no email, a mailbox not believed; theirs: a caller from whom message text is hidden).
- Right after it cherry-pick 6aaa9b1a4 (`claude/final-build-tevl2-f`, never merge that branch; read and found right on 25 December): CRM import profiles onto our `status` and `address`. Run `tools/seed/crm-profiles.test.ts` and `crm-exports.test.ts`.
- K1 is stricter: tenant migrations 3630 to 3638 and 3734 are ours (3734 changes `tenant.schedule_holds` of 3721); platform 4030 to 4034 are main's. Our tables need entries in the fingerprint of `whole.ts`. `json-types` checks every `postgres(` call. Every `fc.assert` is awaited. `tracks/part-*.json`: own side, main's `priority`.
- The restore renumbers record versions: test what an assessment does with a restored lead (`written_version`, `pending_base_version` of `tenant.inbox_lead_assessments` hold versions of the lead record).
- `defineJob({ account })` when it is in main: `inbox.leads.assess` drops (decided after the review of the merge, not waits), `inbox.leads.merge` records. `finance.tax` stays last-but-ours in the feature list (main's keys first).
- `pnpm install --frozen-lockfile` before `pnpm check`; `git fetch --unshallow origin main` before `frozen --reviewed`; one test run before `prune-test-tenants`. The KINB9 test file: main's side.
- No suite is added to the core list of `tools/accept/suites.json`; no limit or cap is changed.
- After the pull request is open, nothing is pushed until the chain session writes "at the head".

- Read chain F's merge of main with this track first: 3fdb80a14 and what was repaired after its review, `autobuild/reports/TEVL2mergemain2.md` on `claude/final-build-tevl2-f` (never merge that branch).

## Waits
- F-TINB4-S08d-3 (workflows, medium): chain E repairs it after TINB4 is in main; nothing to build here.
- Three screens (assessment panel with "Assess now", possible duplicates with the merge dialog, lead qualification settings) wait for TUI17 and TUI01: a second run of this track. The closing report names them as open.
- `lead.address` is one line of text: a street of several lines needs joining in the future load of the import.
