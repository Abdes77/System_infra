# TINB4: hand-over (keep current; faults not repaired in main: number, area, severity only, the repository is public)

Branch `claude/final-build-tinb4-e` (chain E, copy of `claude/final-build-tinb4`, never push to that one). The state is `autobuild/state.json`; the order of work is `autobuild/plan.json`; `autobuild/ORCHESTRATOR.md` is the loop.

## To go on
1. New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.
2. `node autobuild/ab.mjs takeover --lean` (another session) or `resume`, then `start`. Do what it prints.
3. If a build would escalate to Fable (attempt 3), start it on Opus: `COORDINATION.md` section 13.

## Steps left
**Parked on 25 December 2026, 15:05 UTC (weekly limit of the account); 18 of 24 steps closed. The chain session wakes the track after Thursday 31 December, 21:10 UTC.** Reviewed head for others to build on: 215e3d9c6 (S08f).

- **S08i is built and passed its gate (86858b625); its review is NOT finished.** The reviewer's repairs are not in the code: they are `autobuild/handoff/TINB4/TINB4S08i.review.patch`, made against 86858b625 (checked: it gives exactly the reviewer's tree).
  To go on: `resume` (or `takeover`), `git apply --binary` of that patch, then start the printed review agent on Opus with the printed prompt and these lines: the review was begun by another reviewer, whose repairs are in the working tree; judge them as well.
  - Owed: the full verify on the final tree (test database built anew first), the time of the four test files `unsent-meeting`, `lost-turn`, `stranger-in-thread`, `visitor-bookings` in it (the brief: under 45 s together; the reviewer read 45.7 s when only they ran, and `unsent-meeting` 15.4 s of 20), the review report with its `Verify:` line, then the gate. Over 45 s: make a test cheaper, change no limit.
  - Run on the reviewer's tree: the plan's existing suites (130 files, 2,311 passed), K1 (0 leaks), typecheck, lint, check. The reviewer took 50 guards out one at a time; 17 turned no test red at first, 5 still do not (two are redundant, one needs a race, for two no wrong result was found by reading).
  - Repaired there, five points, all low or low to medium: a refused turn comes back; cancelled meetings are found without a stored offer; a notice comes in time for a meeting within the hour; one failed notice stops no other; an inbox without a binding does not fail the sweep.
  - Open from the review, numbers only (details with the chain session): F-TINB4-S08i-4 (inbox sweep, low to medium), F-TINB4-S08i-5 (inbox notice, low); F-TINB4-S08i-3 was found again. S08i-4 is decided and repaired before this step closes, or taken into S09.
- S08g: its brief still needs one addition when S08i closes: the notice about a stranger's emergency gets a text of its own from the catalog (F-TINB4-S08f-6), and the test that pins the text, `packages/server/test/schedule/calendars-flow.test.ts`, is changed in the same commit (take that file out of the step's `protect`).
- S08j is drafted, not in the plan: copy `draft-TINB4S08j.md` to `autobuild/steps/TINB4S08j.md`, run a copy of `draft-add-TINB4S08j.mjs.txt` as `.mjs` from the repository root, add S08j to the lists of reviews in the briefs of S09, S10 and S11, replan, delete the two drafts.
- S08g: storage limit of files from outside, and the notice's own text (F-TINB4-S08f-6).
- S08j: `unconfirmed: null` for a caller who may not read the messages (TEVL2-merge2-5).
- S09: attack cases, permission matrix, the blind whole-track review. Its builder also gets F-TINB4-S08i-2 and -3 (low, inbox).
- S10 (acceptance), S11 (documents), the closing.

How this session worked, beside `ORCHESTRATOR.md`:
- **A step's gate refuses any change to a brief or to the plan.** Between steps: when a gate has just issued the next step and no agent was started, `git checkout -- autobuild/state.json`, change plan and briefs, `node autobuild/ab.mjs replan`.
- **Reviews are blind.** The prompt ends the diff with `-- . ':!autobuild'` and forbids the builder's report, `FINDINGS.md` and this folder until the reviewer's own findings are written down.
- **No Fable agent while the account is over 70 percent** (orders 871, 872). The plan names Fable for S08j and S09 (permissions, isolation): over 70 percent the review runs on Opus at high and gets a line in `autobuild/FABLE_OWED.TINB4.md`. S08e and S08f had theirs on Fable. Builders never run on Fable.
- The full verify takes 2,050 to 2,650 s here. Red only at KINB9's time limit, or only in the clean-up hook of `packages/db/test/isolation-probe.test.ts`: run it again on the idle machine and name both.
- Chain session: `session_01LiNex3EWvEKm6pVDSwp3dq` (chain E). It has the details of the open faults F-TINB4-S08d-3, -S08e-*, -S08f-*, -S08i-2, -S08i-3 by message; ask it for them, they are not in the repository.
- The hourly check-in is `trig_01Kvc4pQUp9jyD5DzkCQAn4e` of session_01LiNex1Tj7KCKFWGy2U5Cao, switched off for the park: another session makes its own.
- When S09 is reviewed: send the head at once, chain F's TEVL2 waits. Send every change of `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` or `ReplyContext`.

## The merge of main (at closing, by a builder on Opus, with an independent review)
- TUI17 (226) meets this branch in `contract/inbox.ts`, `inbox/ai/drafts.ts`, `inbox/leads.ts`, `procedures/inbox.ts`. `senderProven`: keep BOTH restrictions (ours: staged, outbound, no email, a mailbox not believed; theirs: a caller from whom message text is hidden).
- Right after it cherry-pick 6aaa9b1a4 (`claude/final-build-tevl2-f`, never merge that branch; read and found right on 25 December): CRM import profiles onto our `status` and `address`. Run `tools/seed/crm-profiles.test.ts` and `crm-exports.test.ts`.
- K1 is stricter: tenant migrations 3630 to 3638 and 3734 are ours (3734 changes `tenant.schedule_holds` of 3721); platform 4030 to 4034 are main's. Our tables need entries in the fingerprint of `whole.ts`. `json-types` checks every `postgres(` call. Every `fc.assert` is awaited. `tracks/part-*.json`: own side, main's `priority`.
- The restore renumbers record versions: test what an assessment does with a restored lead (`written_version`, `pending_base_version` of `tenant.inbox_lead_assessments` hold versions of the lead record).
- `defineJob({ account })` when it is in main: `inbox.leads.assess` waits, `inbox.leads.merge` records. `finance.tax` stays last-but-ours in the feature list (main's keys first).
- `pnpm install --frozen-lockfile` before `pnpm check`; `git fetch --unshallow origin main` before `frozen --reviewed`; one test run before `prune-test-tenants`. The KINB9 test file: main's side.
- No suite is added to the core list of `tools/accept/suites.json`; no limit or cap is changed.
- After the pull request is open, nothing is pushed until the chain session writes "at the head".

- Read chain F's merge of main with this track first: 3fdb80a14 and what was repaired after its review, `autobuild/reports/TEVL2mergemain2.md` on `claude/final-build-tevl2-f` (never merge that branch).

## Waits
- F-TINB4-S08d-3 (workflows, medium): chain E repairs it after TINB4 is in main; nothing to build here.
- Three screens (assessment panel with "Assess now", possible duplicates with the merge dialog, lead qualification settings) wait for TUI17 and TUI01: a second run of this track. The closing report names them as open.
- `lead.address` is one line of text: a street of several lines needs joining in the future load of the import.
