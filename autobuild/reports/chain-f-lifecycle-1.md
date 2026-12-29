# chain-f-lifecycle-1: the automatic deletion of closed accounts, made safe to switch on

Build session of chain F. Board orders 501 (1) and 514 (F). Branch `claude/chain-f-lifecycle-1`, from main 2e056ed73.

## What main already has (the orders say it has nothing)

`packages/server-admin/src/lifecycle/auto.ts` (T11FS06) is an hourly part of the lifecycle tick
(`LIFECYCLE_HOURLY`; admin cron route and staff worker). It makes a `delete` operation 7 days before
the day, `notice.ts` mails the billing user, `delete.ts` runs it. So no job is added here. The faults
below are in that job. Read in the code; each needs a test that is red on main first.

| # | Fault | Where |
| --- | --- | --- |
| G1 | No switch. It runs as soon as `OPS_S3_BUCKET` is set, which RUNBOOK asks for before the next hosted release | auto.ts |
| G2 | Reopened between the last look (`reopened()`) and the first removal: the open account is deleted. RUNBOOK says so itself | delete.ts, `objects` |
| G3 | `setRetention` moves or cancels only a `queued` deletion; one that is `running` in `check` or `retain` goes on | delete.ts, lifecycle.ts |
| G4 | All days are judged on the process clock (`new Date()` of the tick). One wrong clock mails every closed account a wrong day, or deletes early; `closed_at` can be dated in the past | auto.ts, delete.ts |

## The questions, answered

1. **Which closings count, from when.** Only `platform.tenants.status = 'closed'`, from `closed_at`:
   closed on the customer's wish (`tenants.close`), and a trial without a card that ended (30 days
   read-only, then `billing_advance` closes it). **Unpaid never counts**: `past_due`, `restricted` and
   `shut` leave the status `active`; a test holds an account that has been `shut` for a year.
2. **Reopened, extended, restored, held.**
   - Reopened: the waiting deletion is cancelled (exists). Closed again: new 30 days, new notice.
   - At the same moment: "The line" below. Longer retention: read again at both looks.
   - Restore open: the deletion ends `restore_open` (exists), now also asked under the lock. A finished
     restore does not move the day: REQUIREMENTS counts from the closing; staff lengthen the retention.
   - Held: `lifecycle.cancel` holds until the account is closed again (exists).
3. **The tenant's own longer retention** wins, never a shorter one (database checks, exist).
4. **A clock that jumps.** The hourly part compares the tick's time with the database's `now()`: more
   than 5 minutes apart, it makes, mails and dates nothing and reports `skipped: 'clock'`. Both looks of
   the runner judge the closing day and the 7 days since the notice on the database's clock. One wrong
   clock can delay a deletion, never bring it forward.
5. **What is kept.** The audit log 7 years or longer, the certificate, `retained_archives`,
   `trial_uses`, `service_credits`. **Financial documents: a gap, not closed here.** Main has no table of
   issued documents: a customer's invoice is a record of a type it built, and its PDF, and the deletion
   removes both. No rule can recognise them. RUNBOOK and HUMAN_TODO make it a condition until that is
   solved: the key goes to **single accounts that staff have checked** for such documents, **never to a
   plan**. The gap is an entry of OPEN_QUESTIONS, and told to the chain session.
6. **Who is told.** The person responsible for payment, by email, at least 7 days before, naming the day
   (exists); staff by the alert `deletion_due`. **Nobody told, nothing deleted** (the chain session,
   25 December, 01:06 UTC): for an account without a usable address no automatic operation is made. The
   hourly part looks again each hour, so an address entered later starts the notice and its 7 days. Once
   its day has passed, staff get an alert of severity warning (which is mailed) that says why it was not
   deleted; they delete it by hand or enter an address. `progress.notice` no longer stands in for a sent
   notice. A departure from T11F's decision: recorded in DECISIONS, no owner question.
7. **How staff see and stop it.** `lifecycle.retention`, `cancel`, `setRetention` and the switch. Their
   screen is `autobuild/UI_DEFERRED.md` line 84, not built here.
8. **The switch**, feature key `lifecycle.auto_delete`, off everywhere at first. Staff give it to one
   account with the overrides they have (audited). The code allows a plan too, for later; point 5 says
   why nobody does that now. RUNBOOK says that `pnpm seed:platform` must have run.
   - **Off:** nothing new is made or mailed. A waiting automatic operation stays `queued`, removes
     nothing and gets the mark `progress.paused`.
   - **On again:** the hourly part replaces a marked operation nobody took over (`requested_by` null)
     by a new one with a new notice and 7 full days. Until then a marked one never goes on, key on or not.
     Off and on again before anybody looked: no mark, the old notice and its day still hold.
   - A deletion staff asked for, or took over, never looks at the switch, the day or the notice.
   - Not shown to customers: `me` and `billing` leave the key out of what they answer.

## The line

`mayDelete(tx)` is the one question: closed, the same `closed_at` as the operation's own (for **every**
deletion, not only automatic ones), no open restore; for an automatic one also: key on, not marked
paused, day reached, `not_before <= now()`, notice sent 7 days ago (always one that was sent), on the database's clock.

- **Look 1, in `check`, before Stripe.** Nothing was done yet, so key off: marked and `wait` (`queued`).
- **Look 2, `beginRemoval`, right before the first removal.** One transaction: `lockTenant`, then
  `mayDelete`, then the mark `cursor.removalStartedAt` written by the lease-fenced checkpoint on the same
  transaction, so a holder that lost its lease rolls back and stops. No: it ends `cancelled` with
  `not_closed`, `extended`, `switched_off` or `not_due`; none is a hold (`blocked` in auto.ts), and it is
  never put back to `queued` at a later phase.
- **After that commit it runs to its end**, whatever the status or the key say.
- Only the operation that is itself past the line (its own mark, or its phase `purge`/`platform`, or its
  `filesRemoved` not null: this covers one `running` at the release) skips `mayDelete`. **Every later
  operation asks it in full**: staff may have restored the account after a deletion failed half-way.
  A failed one is finished by staff with `tenants.delete` (the alert `lifecycle_failed` names it), or by
  the next automatic one with its own notice.
- **Financial documents** (chain C, order 591): an account with a posted financial document is never
  deleted by the automatic job. S2 leaves one named place for the question, before phase `objects` and
  outside the lock (it reads the tenant's database); the call, `countPostedDocuments(tx)` of
  `packages/records/src/store/document-state.ts`, is built after T15D is in main. Until then main has no
  such document and no status to ask; RUNBOOK carries the rule.
- `removalBegun(tenantId, conn)`, the same over all deletions of the tenant not `cancelled`, serves a
  reopening only.
- The operation's own `closed_at` is saved at look 1 before any `wait`; one that was null and is dated
  later is no new closing.
- **Paused** has one definition, used everywhere (claim, replacing, alert, archive drop, restore guard):
  `state = 'queued' and requested_by is null and reason = 'automatic' and progress ? 'paused'`. A
  taken-over one is not paused and blocks an archive drop and a restore like any other.
- The claim leaves out only `queued` automatic operations that are paused or whose key is off. A
  `running` one is always claimed, so it ends or finishes.
- `check` still cancels the Stripe subscriptions before `retain`: an account reopened in between needs a
  new subscription (RUNBOOK says so).

**Migration: none.** The marks are in `cursor` and `progress`, which `cursorOf` and `progressOf` carry on.

## TUI08 (`claude/final-build-tui08`, not in main)

Its reopen asks only `tenants.removal_started_at` (its 5989), set in the old `procedures/delete.ts`, where
nothing is removed any more. **Condition of its merge:** `beginRemoval` sets that column in its
transaction (one line), or reopen asks `removalBegun`. A test here fails when the column exists and
`beginRemoval` leaves it null, so the merge cannot forget it. None of its files is changed here.

## Steps (one builder, opus; each reviewed on opus at high by an agent that did not see the work)

- **S1. The switch and the hourly part.** `features.ts`; `auto.ts` and `notice.ts` (key in the SQL, before
  the limits; mark, replace, clock); `tick.ts` (a paused or switched-off automatic operation is not
  claimed; the seam `databaseNow` in `LifecycleSeams`, never from the environment); `alert-rules.ts`
  (`deletion_due` without paused ones; the new warning for an account nobody can be told about, with its
  text); `packages/db/src/archive-drop.ts` and the restore guard (a paused
  operation blocks neither); `me.ts`, `billing.ts`; `testing.ts` and `isolation/world.ts` (key out).
- **S2. The line.** `delete.ts`, `operations.ts`, `tick.ts` (checkpoint on a given transaction),
  `auto.ts` (the codes). The race is proved with two real connections in both orders, held at the lock,
  never with a sleep. Also: a stale lease holder; off, marked, on, claimed before the hourly part;
  takeover, `setRetention` and `cancel` on a paused one; key off and longer retention during `retain`;
  reopened and closed again under a staff deletion;
  key off between two slices of `purge` and of `retain`; a restore open after a failure past the mark, then
  the next deletion; closed a year ago, notice sent, process clock 8 days ahead; a failure after the mark; one running at the release.
- **S3. Documents.** RUNBOOK, ARCHITECTURE, DECISIONS, design part 11 (2.12), THREAT_MODEL, HUMAN_TODO,
  OPEN_QUESTIONS.

Existing tests run on a time 400 days ahead: they get `databaseNow` and the key by override; no assertion
of theirs is loosened. Each step: its own tests, then one full `pnpm verify` with exit 0. At the end:
fable at high over the whole diff with planted faults, `pnpm kpi:k1 --gate`,
`node tools/checks/frozen.mjs --reviewed`, push, draft pull request.

## Record

- 25 December 2026: premise corrected and sent to the chain session.
- 25 December 2026, 00:58 UTC: the chain session confirmed the premise, corrected orders 501 and 514,
  approved G1 to G4 and set the rules for the switch in point 8. The Deploy line and
  `docs/HUMAN_TODO.md` name that staff turn the key on; RUNBOOK's sentence on the bucket changes (S3).
- Baseline: 7 lifecycle test files, 91 tests, pass on unchanged code.
- Part 2: no branch has `login-second-factor.tsx` (386 heads swept). TUI01 plans it in its part B without
  a step (`claude/final-build-tui01-c`, `autobuild/handoff/TUI01/facts-account.md` section 3); the chain
  session was asked to say on the board that chain F builds it. Look at that branch again before the first commit.
- 25 December 2026: plan review, round 1 (opus, high): 10 MUST, 5 SHOULD. Taken: 1 to 8, 11 to 13, 15.
  9, 10 and 14 are met by leaving out what the plan had added beyond the approved points (no deletion
  without a notice; the rule for financial documents; the day after a restore), each written down above.
  13 in part: the key stays allowed in a plan, else the 30 days of REQUIREMENTS need a click per account.
- 25 December 2026: plan review, round 2: five MUST, all taken (claim of running ones, `mayDelete` for
  later operations, one definition of paused, `not_before` on the database's clock, no plan-level key
  now). By the reviewer's word no third round is needed. S1 starts.
- 25 December 2026, 01:10 UTC, chain D's answer (order 575): TUI08 writes nothing into
  `lifecycle/delete.ts`; it waits for the reviewed commit of `beginRemoval` and `removalBegun` and then sets
  its column there or drops it. Its reopen ends a waiting automatic deletion and refuses once
  `removalBegun` is true. So S2 is pushed as soon as it is reviewed, before S3, and its commit goes to the
  chain session at once.
- At the merge of main: pull request 189 (TIMPL1) adds one call near the end of `deleteTenant` in
  `lifecycle/delete.ts` (it leaves the shelf of import profiles). Keep it.
- Part 2, 25 December 2026, 01:50 UTC, the chain session: the wider scope is agreed. The changes in the
  sign-in callers go in one commit of their own, for TUI01. The browser test gets a stack or project of its
  own with authenticator sign-in on; `.env.e2e` and `docs/DECISIONS.md` line 2732 stay as they are and no
  time limit is raised. `docs/HUMAN_TODO.md` 12.T05-1 says that no customer may be required to use a second
  factor before the pages for renewing backup codes and for a forgotten password exist (board, for TUI01).
  The uncounted wrong passwords at `/two-factor/enable` are repairs 3's.
- S2's brief is `chain-f-lifecycle-1-S2-brief.md`; where it differs from "The line" above, the brief holds
  (the question about documents stands inside `objects`; a takeover starts with the closing staff saw; a
  retention lengthened by more than 7 days ends `extended` at look 1). Accepted: after a deletion that
  failed half-way `removalBegun` stays true, also after a restore, so such an account cannot be reopened.
  For chain D, with the commit of S2: that sentence, and that its reopen should end or refuse every queued
  deletion, also one staff asked for, and locks overrides before the tenant, against `tenant-lock.ts`.
- Part 2, 25 December 2026, 01:56 UTC, the chain session: the suite `test:second-factor` and its GitHub
  step are agreed. Its room comes only from `workflow-engine`, `billing-stage:matrix`,
  `workflow-permissions` and `kpi:lifecycle:kl4` (fresh run each, limit at least 1.5 times the reading);
  `check:selftest` is left alone (pull request 138). The limits change last, just before the pull request,
  on the main of that hour. The pull request shows that the page's test really ran on GitHub.
- S3's texts are drafted: `chain-f-lifecycle-1-S3-texts.md` (31 places, 10 files; `[CHECK S2]` marks to
  settle). Decided on what it found: (1) no staff procedure sets the person responsible for payment, so the
  alert must not promise "enter an address"; S2 corrects its text to deleting by hand or RUNBOOK.
  (2) The staff app's plan page offers the key; its files are TUI08's, so chain D is asked to add the key
  to `NOT_FOR_PLANS`. (3) With the key off nobody is reminded of the 30 days: written in RUNBOOK and
  HUMAN_TODO as a task of staff.
- 02:00 UTC: S1's independent review started on a fixed snapshot of its diff while its verify runs.
  Chain D asked, through the chain session, for `lifecycle.auto_delete` in `NOT_FOR_PLANS`.
- Part 2's plan is rewritten after its review (`chain-f-second-factor-plan.md`, all 12 findings); a second
  reading by an agent that did not write it is started. Open: the core list of the acceptance has too little
  room for the new suite (83 s to be found against about 174 needed), put to the chain session; and the
  form of the CI step (a condition in the shell, because the rule allows no `if` on a step), to be judged
  by the reviewer and shown openly in the pull request.
- Chain session, 02:02 UTC: measure the new suite, take only the room the rule gives after pull request
  138's 16 s; if that is not enough, land without the acceptance entry, with GitHub running it and one open
  line in the pull request and in docs/DECISIONS.md; no cap is raised. CI: a job of its own that the joining
  job `browser` needs is preferred, if ci-workflow.test.ts allows it unchanged; the shell condition is second
  choice; the plan's reviewer decides. `NOT_FOR_PLANS` is on the board for chain D.
- **S1, independent review (opus, high; snapshot tree 786cad706, read only): one MUST, seven SHOULD, no path
  found that deletes a queued operation with the key off.** Decided:
  - M1 (key off and on again between two hourly parts keeps the old notice and day): stays as the reviewed
    plan has it. The account still had its full 7 days from a notice it got; what is missing is a second
    notice. The repair belongs where the key is written (`overrides.ts`, `plans.ts`), files of TUI08, which
    this session may not change. Written openly in DECISIONS and RUNBOOK (S3): whoever wants to stop ONE
    deletion cancels it or extends the retention, and does not flick the key. Told to the chain session.
  - S1 (a half-done deletion that ended `failed` with the key off is made no more, and its alert goes away
    after 7 days): repaired in step S2, where "past the first removal" gets its definition: the alert stays
    until the deletion is done. Nothing is started by itself with the key off.
  - S2 (no mail key: the stand-in answers "sent"), S3 (a notice refused for ever raises no alert and fills
    the batch), S4 (`deletion_due` announces what will not happen), S5 (one account's error stops the hour):
    repaired now, each with a test. Tests for planted faults 5 and 6 (7 and 8 if a seam exists).
  - S6 (staff refused once in a rare race; pressing again works) and S7 (`readRetention` shows a paused one as
    pending, no screen reads it): left, recorded here.
- **M1 is repaired after all** (the chain session asked, 02:03 UTC, whether it closes in this chain's own
  files). `override_at` is not written by `overrides.setFeature`, but its `platform.staff_audit` row is, in the
  same transaction, with the time. A queued automatic deletion made before the key's last switching off is
  held back from then on, marked by the next hourly part and replaced: new notice, 7 full days. It can only
  hold back. A switching off through a plan leaves no such row; there the hourly part stays the net. This
  replaces the sentence "Off and on again before anybody looked" in the plan above.
- Part 2's plan, second reading (opus, high): "change first", 3 MUST and 3 SHOULD, all taken into the third
  version: the ten codes can no longer be lost in `scan`; the callers and the page reach main in one merge;
  CI gets a job of its own that the joining job `e2e` needs. That job needs `ci-workflow.test.ts` to demand
  two jobs in place of one (stricter, nothing taken away), so not "unchanged" as the chain session hoped;
  the reviewer chose it all the same, because the shell condition slips past a rule's wording.
- Chain session, 02:07 UTC: the stricter CI rule (`e2e` needs `browser` and `second-factor`, both results
  demanded, each seen red) is agreed; it gets a line of its own in part 2's pull request.

## Hand-over (02:12 UTC, 25 December; the account may stop at about 03:20 UTC)
**The newest state is always the last entry of this section.**
- *Done and reviewed:* both plans (part 1; part 2 in its third version), the S2 brief with its additions.
- *S1, pushed as an interim state, NOT ready:* built and read by the independent reviewer; first full verify not
  ended (2,208 test files through, none failed). Its repairs are open: no mail key counts as "sent"; alert for
  a notice refused for ever, and the batch's order; `deletion_due` only when it will happen; one candidate's
  error must not stop the hour; off and on again read from `staff_audit`; the alert's text; tests for staff
  deleting a paused account and for the untold alert while a deletion runs. Details: S1's review above.
- *Next:* repairs, focused tests, commit, push, second full verify. If that cannot end by 03:10 UTC: draft pull
  request, and GitHub's whole run on exactly that commit is the proof (chain session, 02:10).
- *Then:* S2 by its brief, push, name the reviewed commit of `beginRemoval`/`removalBegun` to the chain session;
  S3 from the draft texts; fable review of the whole diff; `pnpm kpi:k1 --gate`; `node tools/checks/frozen.mjs
  --reviewed`; part 2 from its plan on `claude/chain-f-second-factor`.
- *Correction to part 2's room:* chain E measured `workflow-permissions` and `billing-stage:matrix` as tight
  (order 626): do not count on their seconds. `workflow-engine` and `kpi:lifecycle:kl4` remain, about 52 s before
  pull request 138's 16, so expect to land without the acceptance entry.
- 02:22 UTC, decided by the chain session: `test:second-factor` lands without an acceptance entry and lowers no
  other suite's limit; an open line in DECISIONS and in the pull request says so. The plan is changed.
- 02:23 UTC. **S1's first full verify: exit 1** after 2,694 s at `pnpm test`: 6 tests in 4 files failed, 106,140
  passed, 63 skipped; the checks after `pnpm test` did not run. (The entry of 02:12 says "none failed": true
  of what had run by then only.) Causes: two inventories that must name what is new (`exports.test.ts` twice,
  `contract.test.ts` once: `pausedDeletionSql`, `lifecycle.auto_delete`), and the key left in a plan of the
  shared test database by this step's own tests (`tools/seed/platform.test.ts` twice, `device/open.test.ts`
  once, to be confirmed by the second run). Being repaired with the review's points. The feature list of
  `contract.test.ts` needs its line in DECISIONS (S3) and the frozen check.
- 02:31 UTC, board order 655 (keeper's ruling): the automatic deletion must ask `countPostedDocuments` before
  phase `objects`; an account with a posted financial document is never deleted automatically. It does not
  apply on main: `git merge-tree` of `e62ebe79c` conflicts, `document-state.ts` and both its test files are not in
  main, and the commit also changes `rights.ts` (permissions), which must not come along. **So it is a step of
  its own, S4, built after T15D is in main:** in `mayDelete`, at both looks, for automatic operations only,
  `getTenantDb(id, 'admin').read(countPostedDocuments)` (at look 2 before the transaction on the platform
  database; an answer that fails counts as "do not delete"); refusal code and a staff alert; staff's deletion
  by hand unchanged; tests with a posted, a reversed and a draft document. S2 leaves one clearly named place
  for it. **Until S4 is in, the key is switched on for no account** (RUNBOOK, HUMAN_TODO, Deploy line).
- 02:38 UTC. **S1's repairs are in** (review points S2 to S5, M1, the missing tests, the six failures of the first
  verify). By the builder: 44 planted faults, each turned a test red, all taken out; typecheck, lint and check 0;
  focused run 370 files passed, 1 failed (9,393 tests passed, 6 failed). The failed file, `billing-stage/
  states.test.ts`, met a tenant that was suddenly `closed`; it passed twice since and in the first verify; the
  cause is NOT proven (suspected: another file's billing job in the shared database). Watch it in the whole run.
  `stack.slow.test.ts` (`ERP_SLOW_TESTS=1`): 2 tests of "drops the old month" fail; the same 2 fail on main 2e056ed73.
  `deletion_untold` opens on the first possible day, not on `not_before`, which moves on each hour.
- **Next:** draft pull request; GitHub's whole run on this commit is S1's second verify. The reviewer reads the
  repairs. S2's builder starts.
- 02:42 UTC. **The six failures of `billing-stage/states.test.ts` are explained; not S1's, the gap is in main.**
  Trace in the test database: that file's tenant had the stored state `closed` since the day its 40-day-old
  trial was over; only `platform_api.billing_advance` writes that, and `billing/advance-notices.test.ts` ran it in
  the same four seconds. Its helper `narrowedPlatform` holds all other tenants with `skip locked`: a row being
  written at that moment is skipped, and after its commit the sweep takes it. Reproduced by a test that puts the
  commit there (red: `closed`; green after). Repair: a hold that is not whole is let go and tried again
  (`holdOthers`); a commit of its own. The three files beside each other 4 times: 105 of 105 each time.
  *The product:* the sweep closes only a card-less trial whose read-only days are over, by the database's clock,
  which is its rule; no other account was closed, and nothing was deleted. S1's own tests run no billing sweep.
- **S1's review, second round: accepted, no MUST.** SHOULD 1 (`no_mail`/`no_store` say nothing aloud) and 2
  (match the audit row by `input.tenantId`, not `target`) go to S2's builder. SHOULD 3 (an index on
  `staff_audit`) needs a migration: with S4, its number asked first. SHOULD 4 (`plans.setFeature` refuses the
  key) after TUI08, whose file it is: with S4.
- 02:53 UTC, board order 675 (GitHub is clogged): no push to `claude/chain-f-lifecycle-1` (pull request 227) until it
  is among the next three of the lane; commits are collected on **`claude/chain-f-lifecycle-1-work`** (no pull request).
  Unfinished work is saved there as commits marked "snapshot"; they are not part of the branch's history.
- **S1's proof is one full local verify of `92a6080f4`, started 02:51 UTC** in a worktree of its own
  (`/home/user/s1-verify`) with a PostgreSQL and a network of its own (`unshare -n -m`): every start of a test
  run closes test tenants older than 5 minutes, so two runs on one database are no proof. Result: `s1-verify.exit`
  and `s1-verify.txt` in the session's scratchpad.
- 02:54 UTC: pull request 227 shows `verify` and `e2e` red on `385f46a89` and `92a6080f4`: both runs were cancelled
  (order 675), no part failed, `static` passed on `385f46a89`. Said once in a comment there. Needs a new run at its turn.
- 03:24 UTC, board order 711: two faults of main go into S2, red tests first. (a) `createOperation` for a deletion
  takes no tenant lock: it now locks the tenant and looks at `closed` in the transaction of the insert; the
  takeover in `procedures/delete.ts` too. (b) a staff request is bound to its closing at the request, not only
  at `check`. TUI08 (`f1a839bb0`) reopens with the tenant's row first and a table lock on `tenant_operations` last;
  `beginRemoval` takes the tenant, then the operation: read, no ring; a test holds it. TUI08 has no column
  `removal_started_at` any more; what S2 had for it is taken out. For TUI08 later: its own `removalBegun` is
  to be replaced by the one of `lifecycle/delete.ts`.
- 03:47 UTC. **S2 is built** (`beginRemoval`, `removalBegun`, `mayDelete`, `checkpointOn`; S1's two review points; the
  two faults of order 711). By the builder: 56 planted faults, one at a time, each turned a test red; server-admin,
  lifecycle isolation and db lifecycle 159 files, 2,220 tests passed; typecheck, lint, check 0. `ERP_SLOW_TESTS=1`:
  18 passed, 2 failed, the two "drops the old month" that S1's builder saw failing on main 2e056ed73 too. Not
  run: full verify, `export-full.slow`, `tools/perf/lifecycle-run.ts`. Open: independent review, then S3 (the
  builder's sentences for `[CHECK S2]` are below).
- Lock order against TUI08's reopening: nothing holds a row or write lock on `tenant_operations` and then waits
  for a tenant's row (every file read; one test with the exact table lock; the reversed order gave a real deadlock).
- **For chain D:** `removalBegun(tenantId, conn)` from `lifecycle/delete.ts` (their own has the arguments the other way
  round and also looks at `deletion_certificates`; mine does not). It stays true after a half-way failure, also when
  staff restored the account since: such an account is not reopened.

### S2's answers to `[CHECK S2]` in the S3 texts
1. Line: add "Its mark is `removalStartedAt` in the operation's `progress`."
2. Reopening list: `running`/`failed` with `progress.removalStartedAt`, or phase `purge`/`platform`: do not reopen. Phase
   `objects` without it: `running`: reopen at once and read again; `failed`: nothing was removed. An earlier release's
   deletion with `filesRemoved` above 0 also counts as begun.
3. Failed half-way: `lifecycle_failed` stays open until a later deletion is done, whoever asked for it; key off: nothing
   starts by itself.
4. Running deletion and the switch: before the line it ends `cancelled`/`switched_off`; in `check` it is marked paused and
   waits. Off and on again counts as switched off (new email, 7 full days); only a switch through a plan is not seen
   before the hourly job. The older sentence on this in the texts and DECISIONS goes.
5. Clock: day and 7 days judged on the database's clock at both looks; too early: first look waits, last look `not_due`.
6. More time: in `check` a new day at most 7 days away makes it wait; from `retain` on a day not reached ends it `extended`.
7. Codes: `not_closed`, `extended`, `switched_off`, `not_due` (cancelled), `restore_open` (failed); `posted_documents` with S4.
8. Posted documents: a named place in `mayDelete`, automatic only; one comment today, asks nothing.
9. The closing is written with the request under the tenant's lock; a takeover replaces it; a request right before a
   reopening is refused `not_closed`; an earlier release's deletion whose tenant was closed after it was made ends
   `not_closed`: ask again.
10. THREAT_MODEL: new row "a request in the instant before a reopening": lock and closing; proof `line.test.ts`; for the
    runners add `tick.test.ts` "checkpointOn".
11. No migration. 12. Deploy: one in `retain`, or in `objects` before its file count, is asked again and ends
    `switched_off`; its Stripe subscriptions are already cancelled.
13. No bucket or no mail provider: the log says `lifecycle: auto_deletion.skipped no_store` / `no_mail`, with an error report.
Known limit: a deletion asked for while `closed_at` was empty cannot tell "dated since" from "closed again since".
- **S1 is proven: full local `pnpm verify` of `92a6080f4`, exit 0** (isolated; 02:51 to 03:4x UTC): 2,458 files and
  106,156 tests passed, 34 files and 63 tests skipped, none failed; typecheck, lint and check ok.
- 03:48 UTC: S2's full verify of `70c29a7c1` started the same way (`s1-verify.exit`, `s1-verify.txt` in the scratchpad;
  about 50 minutes); S2's independent review and S3's documents run beside it.
- *If the session stops here:* read that exit code; read the review; repair; tell the chain session S2's reviewed
  commit; then S3, the fable review, K1, frozen `--reviewed`, merge of main (f4948a84c or later), S4 after T15D.
- 03:58 UTC. **S2's independent review (opus, high, `70c29a7c1`, read only): PASS, no MUST.** Named to the chain session
  for chain D, with what `reopen.ts` changes. In work, a commit of its own: S-1 (the half-done alert compares two
  clocks), S-2 (`notice_sent_at` from the database's time after the send), and four tests (no Stripe call without
  the lease; the mark survives the next save; everything at the line over one connection; a lost commit answer).
  Known and written down: Stripe is cancelled before the line; `removalBegun` stays true after a failure past it.
- The account is full at about 05:05 UTC: no new full verify that would end after 04:55. The repairs' proof is the full
  verify after S3 and the merge of main.
- 04:00 UTC. **S3 is written** (10 files under docs/; document checks exit 0), not committed yet: its sentence on the 7 days
  after the email matches S2's repair of `notice.ts`, so it is committed right after that repair. Until then both are in
  the newest snapshot of the work branch. Later: when chain D's plan page leaves the key out, the RUNBOOK sentence and the
  THREAT_MODEL point go; when TUI08 is in, "reopening by hand" and the count of open questions; when S4 is in, "for no
  account yet" in seven documents and the code `posted_documents`. BUILD_REPORT gets the results of verify and reviews.
- *Next, in this order:* commit S2's repairs, commit S3, merge main, fable review of the whole diff, repairs, full verify,
  K1 gate, frozen `--reviewed`, report. No full verify that would end after 04:55 UTC today.
- 04:24 UTC. **S2's review repairs (15b6067e6), S3 (c23d57154) and the merge of main d4c2ca2bc0 (95fb29761b) are committed.** The builder planted 13 more
  faults, all red. On the merged tree: typecheck, lint, check 0; 99 files, 2,155 tests (contract, config, lifecycle,
  export-delete, db write path) passed. Conflicts: five files, two additions at one place each, both kept.
- 04:24 UTC: the whole-diff review (fable, high, did not see the work) runs in /home/user/f-review, due 04:55.
- *Left for part 1:* its repairs; a full verify of the final head (after the reset); K1 gate; frozen `--reviewed`; report.
  Remove at the end: worktrees /home/user/s1-verify and /home/user/f-review, /var/lib/postgresql/16/s1verify.
- 04:38 UTC. **S2 is proven: full local `pnpm verify` of `70c29a7c1`, exit 0** (3,089 s, isolated): 2,459 files and 106,239
  tests passed, 34 files and 63 tests skipped, none failed. It does not cover the review repairs (15b6067e6) nor the merge
  of main (95fb29761): those get the full verify of the final head, after the account's reset (it would end after 04:55).
- 04:40 UTC, chain session: `70c29a7c1` (S1, S2) is in chain F's bundle 1 (claude/chain-f-bundle-1, 98622e46c), verified there
  with K1. The rest (15b6067e6, c23d57154, 95fb29761, the last review's repairs) goes into bundle 2: **no full verify and no
  K1 of our own for it; name the reviewed head.** A MUST of the last review in S1 or S2 themselves: tell the chain session
  at once, it then holds bundle 1. After that S4, once T15D is in main.
- 04:55 UTC. **Last review of the whole diff (fable, high, at 95fb29761): one MUST, repaired and accepted by the same reviewer.**
  M1: `plans.setFeature` accepts the key, so one switch on a plan would have deleted every closed account of it.
  Repair `f70c17902`: the key counts only as an override of the account itself (`autoDeleteOnSql`); `plans.ts` stays
  untouched (TUI08 changes it). It cherry-picks cleanly on 70c29a7c1: named to the chain session for **bundle 1**.
- 31 planted faults: 30 caught; F42 (a takeover without its closing) is caught since c3fc6b948. SHOULD: test, RUNBOOK
  ("filesRemoved is set", paused day, only the account's own switch) taken; left: the comment of `removalBegun` (TUI08
  calls it), `FAKE_INBOX_DIR` counts as a mail provider also in production (look at it in S4), index on `staff_audit` (S4).
- **Head for bundle 2: `c3fc6b948d18a6bcb79eeb2e3c74aefad0377d12`** (the code of part 1 without S4). Typecheck, lint, check 0; lifecycle and
  export-delete 321 tests passed. No full verify of our own (04:40). The last commit (one test line, two documents)
  came after the reviewer's look.
- **Next:** part 2 (second factor) by its plan; S4 when T15D is in main.
- 04:57 UTC: chain session asked for the other ways to many accounts. All writers of `platform.tenant_overrides` read (also
  TUI08's branch): only `overrides.setFeature` writes the key, one account a call, with an audit row but **without a
  reason** (for S4: whether this key asks for one; staff contract and TUI08's `overrides.ts`). Ways through a plan are
  harmless since `f70c17902`. No branch `-m1` made: the commit is reachable on the work branch.
- 05:20 UTC. **Two faults of main repaired, each red first** (board orders 778 and 776):
  1. `createOperation`: the default `not_before` is cut to the millisecond. Same comparison elsewhere, by reading: export
     requests, leases and checkpoints write JavaScript times (no fault); `lifecycle.setRetention` keeps the
     microseconds of `closed_at`, a day away from any claim (harmless).
  2. Export: every platform column named; `override_reason`, `override_by` left out; a test compares with the database.
     Still in, for a later decision: `setting_preset`, `override_at`; `exportAuthRows` still takes `select *` of
     organization, invitation and subscription (their columns are the customer's own; not looked at in depth).
  A first version of the tick test was red for a wrong reason (called wrongly); corrected and seen red on the old code.
  Lifecycle, export-delete and isolation/lifecycle passed; typecheck, lint, check 0. Independent look: running.
- Part 2 is being built in the main working copy, branch `claude/chain-f-second-factor`; its record is on that branch.
- 05:22 UTC. **Independent look at 6b716d485 and 8078fe818 (opus, read only): PASS.** New head for bundle 2: `8078fe818`.
  Left, older than these commits, for the chain session to place: (1) the export takes every column of the tenant tables but
  `files.bytes`, by reading also sealed `secret_box` values and token hashes (api_keys, portal, scim), not reproduced;
  (2) `actor_staff_id` in audit_log, command_log, record_versions and `experiments.staff_id`; (3) `exportAuthRows` with
  `select *`; (4) `usage_daily` with `api_errors` and `over.*`. Archives made before the deploy keep the note up to 7 days.
  `cancelOperation` writes a lease with microseconds: a cleanup asked in that millisecond waits one tick (harmless).
- 05:25 UTC, **part 2** (branch `claude/chain-f-second-factor`, head 86b34e98f; record moved there later): (a) callers `1eea96563`
  (for TUI01, nothing of the page in it), (b) page with unit tests a4fb4f161, 5c16ecfd9, 86b34e98f. Client and i18n tests
  497 passed; typecheck, lint, check 0; shell 323.71 kB of 350 (+2.8); page chunk 12.34 kB; 24 planted faults red. Trial
  merge with TUI01 clean in our files. Not yet against the real server. Now: (c) browser suite and CI job, (d) documents.
  Then: sign-in review (fable, high, planted faults), full verify, K1, pull request at its turn.
- 05:25 UTC, chain session: `8078fe818` goes into bundle 2. **New task, after part 2, a commit of its own (not S4): secrets
  in the account's export.** (1) Reproduce by a test: seal a known secret, make an api key, a portal and a scim token,
  export, look for them in the file. (2) First find out whether anything reads the export back (restore from the customer's
  archive); if so the manifest names what was left out and the reader must not fail. (3) Left out: sealed `secret_box`
  values and token hashes; staff ids become the word `staff`. (4) Tenant columns by name like the platform ones, a new
  column out until named. Independent review, as it concerns isolation. TADM's `tableShape` list (`ads_deposits.note`): fit to it.

### Secrets in the export of an account (25 December, 08:25 UTC)

- Commit 072a11b878: every column of the tenant and sign-in tables is named (`export-columns.ts`, `AUTH_COLUMNS`); sealed secrets, hashes of tokens and codes, the push address and the Calendly route key are out; staff ids are the word `staff`; the manifest says `leftOut` and `replaced`; format 2 stays. Nothing reads an export back into a database. The builder planted 20 faults, all caught in the end.
- The builder was cut off by the account's limit once; its half-done work was read by this session before it went on.
- Merge of main b0f3c081f: 5bf7a9b8b2 (no new tenant table in it). On it: 22 test files, 333 tests of export, deletion, lifecycle, leak and write path passed; typecheck and check 0, frozen ok; lint 0 after one blank line.
- Under review (independent, opus). Not run: full verify and K1 (bundle 2), `kpi:lifecycle`, restore rehearsal.
- To say at the hand-over: export files made before the deploy hold the hashes until their 7 days are over; the retained audit archive (staff only) holds staff ids whole; the workspace's own audit log still shows a staff member's id by contract.
- 09:20 UTC: independent review (opus): no secret, sealed box, token hash or staff id left; CHANGES for two documents and three tests that proved too little. Repaired in cbeb327193 (also: no link to a finished file of an older rule, `EXPORT_RULE`); 20 faults planted by this session, all red. Second look PASS (23 faults, 22 caught); the one missed (an export under way with another number) has its test now, seen red. Main 25691b4a5 merged; `alert-rules.test.ts` counts 14 parts, one rule of main and one of this branch.
- Left: the comment of `lifecycle.exportLink` in `api-contract-admin/src/contract.ts` does not name the new reason for `export_expired` (chain D works in that file); a second look by nobody at the last small commit (tests and a comment only).

## Hand-over of S4: posted documents hold off the automatic deletion (written 25 December, 09:25 UTC)

**Begin when** track T15D (`claude/final-build-t15d`) is in main. Not before: its `countPostedDocuments` is not in main, and its
commit cannot be taken alone (it also changes `packages/records/src/store/rights.ts`, permissions). Start from main, after bundle 2 is
in. Until S4 is in main and reviewed, `lifecycle.auto_delete` is on for no account.

**What** (owner's question C11F-1, its default): an account with at least one posted or reversed financial document is never deleted
by itself. Staff may still delete it by hand, as today. A draft holds nothing off.

**Where**
1. `packages/server-admin/src/lifecycle/delete.ts`, function `mayDelete`, at the comment `POSTED DOCUMENTS (step S4)`, inside
   `if (automatic)`. New refusal code `posted_documents` (type `DeletionLook`; how it ends: `refusedAs`, as `switched_off` does, not a
   failure). The answer is a parameter of `mayDelete`, not a read inside it: `mayDelete` also runs inside the platform transaction of
   `beginRemoval`, where a second connection could wait for the row this one holds, and no SQL may join the two schemas.
2. The read: `getTenantDb(tenantId, 'admin').read(countPostedDocuments)` from `@erp/records` (a dependency already; T15D exports it from
   `packages/records/src/index.ts`). In all three callers: `check`, `retain`, and `beginRemoval` right BEFORE its transaction. An error or
   anything that is no number counts as "has documents": do not delete, and let the tick try again later.
3. The maker of automatic deletions (`lifecycle/auto.ts`, `createAutoDeletions`: it queues them and sends the notice): it must ask too, before it queues.
   Otherwise the last look refuses, a new operation is made, and the customer is told again and again of a deletion that never comes.
   Ask only for the accounts it is about to queue, one read each.
4. The alert `deletion_due` (`lifecycle/alert-rules.ts`) must not announce such an account; staff need one quiet alert or line that says which closed accounts are
   kept for their documents.
5. Texts: RUNBOOK "Why an automatic deletion ended without deleting" (new row `posted_documents`), RUNBOOK line "It is off for every
   tenant, and it stays off for now", HUMAN_TODO 12.T11F-2, ARCHITECTURE and THREAT_MODEL of this step. Lift "for no account yet" only
   when the chain session says so.

**To find out first**
- Can a document still be posted in a closed account (a job, an API key, the portal)? If so, one posted between the read and the mark
  slips through: then the posting must refuse a closed account under the tenant's row, or the count must be asked again after the mark
  and before the first removal. Prove it either way.
- `countPostedDocuments` reads the document tables of the registry (`TYPED_TABLES` with `document`). Is every table with a
  `tenant_fn.document_guard` trigger in it? Write that as a test on the catalog, so that a later table (purchases) cannot be forgotten.
- Invoices kept as ordinary records of an own type (before part 15) are seen by nothing. C11F-1 says so; keep it in RUNBOOK.

**Tests** (each red first, faults planted after)
- `packages/server-admin/test/lifecycle/line.test.ts`: `mayDelete` with a posted, a reversed, a draft and no document; a read that throws;
  staff's own deletion with a posted one goes on; one posted between look 1 and look 2 stops at look 2 with nothing removed.
- The test of the hourly maker and of `deletion_due`: no operation, no notice email and no alert for such an account; one for its neighbour
  without documents.
- `packages/server/test/isolation/lifecycle`: another tenant's posted document holds nothing off.
- Rows to post with: `closedInvoice`, `draftInvoice` in T15D's `packages/records/test/documents` helpers.

**In the same step, small**
- Index on `platform.staff_audit` for `keyOffSinceSql` (`operations.ts`): a migration, outside a transaction (`concurrently`), a file of its own.
  **Ask the chain session for the number first.**
- `plans.setFeature` refuses `lifecycle.auto_delete` (only the account's own switch counts), and `overrides.setFeature` asks for a reason for
  this key. Both files are TUI08's (`claude/final-build-tui08`): only after it is in main. It changes the staff contract: independent review.
- `emailProviderConfigured` (`packages/server/src/adapters/email-provider.ts`) also says yes for `FAKE_INBOX_DIR` in production: then no notice
  goes out though it counts as sent. Make it count outside production only.

**Review:** isolation and deletion: one independent review on fable at high of the whole diff, with planted faults. Then full verify and K1 (or
the bundle's). Deploy line: one migration (the index), no variable; nothing starts by itself, the key stays off.

**For T15D itself, whichever of the two is second in main:** its new tables and columns need their lines in
`packages/server-admin/src/lifecycle/export-columns.ts` (HOWTO "Add a tenant table", point 5), else `export-secrets.test.ts` is red and invoices
would be missing from a customer's export.

## Hand-over of the `kpi:lifecycle` run (written 25 December, 09:35 UTC)

**Why:** S1, S2 and the export changed what these two readings measure, and nobody has measured them since. The last readings (23 December, before
this work): KL3 list p95 61.1 ms, longest deletion transaction 67.9 ms; KL4 passed in 150 s, slices up to about 12.6 s.
**When:** once, on the head of bundle 2, or on main after it. It does not wait for S4 or T15D (S4 adds one read per look: run KL3 again after it).
**How:** on a machine with PostgreSQL started and nothing else running:
1. `pnpm kpi:k3` when `node tools/kpi/k3-ready.mjs` fails: it makes the 2,000,000 records in `erp_perf`. There is no such database in this
   session's container, so nothing was run here. Local only; never against a hosted database.
2. `pnpm kpi:lifecycle --only KL3 --gate`, then `pnpm kpi:lifecycle --only KL4 --gate`. KL5 (`rehearse:archive`) is not touched by this work.
   It cleans up after itself and writes `autobuild/kpi.json` and a row of `docs/KPI_LOG.md`: commit both.
**Limits** (`tools/kpi/lifecycle.mjs`): KL3 list p95 at most 300 ms, no deletion transaction over 2 s; KL4 no slice over 15 s, counts equal, at most
256 MB a slice. The time limits of the acceptance entries are 50 s and 265 s (`tools/accept/suites.json`).
**What to look at:** KL4's slices. Every column is named now and staff ids are replaced: the reviewer read 200,000 staff audit rows in 2.2 s against
1.1 s before, rows without a staff id cost nothing extra. A slice ends by its budget, so more work should mean more slices, not longer ones.
KL4 compares with the lists `DERIVED_TABLES` and `PLATFORM_TABLES`; a difference in the counts would be a real fault, not a reason to change the limit.
**Files:** `tools/kpi/lifecycle.mjs`, `tools/perf/lifecycle-run.ts`; code measured: `packages/server-admin/src/lifecycle/{export,export-columns,delete}.ts`.
