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
| G5 | A closed account that staff restored since the closing keeps its old day | auto.ts, `DELETE_AT_SQL` |

## The questions, answered

1. **Which closings count, from when.** Only `platform.tenants.status = 'closed'`, from `closed_at`:
   closed on the customer's wish (`tenants.close`), and a trial that ended (30 days read-only, then
   `billing_advance` closes it; REQUIREMENTS section 9: "then deleted under the rule for closed
   accounts"). **Unpaid never counts**: `past_due`, `restricted` and `shut` leave the status `active`.
   A test holds an account that has been `shut` for a year.
2. **Reopened, extended, restored, held.**
   - Reopened: the waiting deletion is cancelled (`not_closed`, exists). Closed again: new 30 days,
     new notice (exists).
   - At the same moment (G2): a new step `beginRemoval` between the last look and the first removal,
     one transaction: `lockTenant` (`for update`), read again everything of point 4, write
     `cursor.removalStartedAt` on the operation. A reopening that locks the same row (TUI08's does)
     comes wholly before (the deletion ends `cancelled`, nothing removed) or wholly after (it must be
     refused). After the mark the deletion runs to its end whatever the status says, as `purge` does
     today: half an account helps nobody.
   - `removalBegun(tenantId, conn)`, exported beside `hasOpenRestoreRun`, tells a reopening that it is
     too late, also after a deletion that failed half-way.
   - Longer retention (G3): `beginRemoval` reads the day again; a later day ends it `extended`.
   - Restored (G5): the day counts from the later of `closed_at` and the end of the last real (not
     dry) restore run that is `done`. An open restore: the deletion ends `restore_open` (exists), now
     also asked under the lock.
   - Held: `lifecycle.cancel` holds until the account is closed again (exists); a longer hold is
     `setRetention`.
3. **The tenant's own longer retention** wins, never a shorter one (database check of at least 30 days
   and 7 years, exists).
4. **What a wrong clock does (G4).** Two clocks must agree. The hourly part compares the tick's time
   with the database's `now()`: more than 5 minutes apart, it makes nothing, mails nothing, dates
   nothing and reports `skipped: 'clock'`. `beginRemoval` judges the closing day and the 7 days since
   the notice on the database's clock alone. So one wrong clock can delay a deletion, never bring it
   forward. Not covered: a database clock that is itself wrong together with every process.
5. **What is kept.** The audit log 7 years or longer (retained files, written before anything goes),
   the certificate, `retained_archives`, `trial_uses`. **Financial documents**: REQUIREMENTS asks for
   at least 7 years; `RETAINED_ON_DELETION` is empty. S1 checks which finance tables in main hold
   issued documents. If there are any, an automatic deletion of an account that has rows in them ends
   `cancelled` with `financial_documents` and staff are told; it is not guessed here how to keep them.
6. **Who is told.** The person responsible for payment, by email, at least 7 days before, naming the
   day (exists). Staff through the alert `deletion_due` (exists). Without a usable address T11F goes
   on in silence. Changed here: nobody told means no automatic deletion; the operation waits, the
   alert stays, and staff delete by hand.
7. **How staff see and stop it.** `lifecycle.retention` (`deleteAt`, the waiting operation),
   `lifecycle.cancel`, `lifecycle.setRetention`, the switch. The screen for the first three is
   `autobuild/UI_DEFERRED.md` line 84 and is not built here.
8. **The switch.** Feature key `lifecycle.auto_delete`, starts off: no plan, seed or test plan has it.
   Staff give it to a plan or to one account through the plans and overrides they have, audited, so it
   can be tried on one account first. Asked at three places: when the operation is made, before a
   notice goes, and under the lock in `beginRemoval`.
   - Off: nothing new is made, no notice goes out, and a waiting automatic operation **stays
     `queued`** and removes nothing (the chain session, 25 December). It gets the mark
     `progress.paused`.
   - On again: a marked operation is replaced (`cancelled` `switched_off`, no hold) by a new one with
     a new notice and at least 7 full days from it, because the day its old notice named may have
     passed and one operation can mail only once. Accounts closed long ago get the same: the notice
     first, then 7 full days.
   - **The line** is the commit of `beginRemoval`. Before it, off stops the operation. After it, the
     operation runs to its end with the switch off too: a half-deleted account is worse.
   - A deletion that staff asked for (`tenants.delete`) never looks at the switch.

**Migration: none.** The mark is in the operation's `cursor` (jsonb), the switch in existing tables.

**Order of Stripe.** `check` cancels the subscriptions before `retain`, so an account reopened during
`retain` has lost its subscription (RUNBOOK says so). Unchanged: TUI08 chose the same order, and a
failure at Stripe must stop a deletion before anything is removed.

## TUI08 (`claude/final-build-tui08`, not in main)

Its reopen patch adds `tenants.removal_started_at` (5989) and sets it in the old `procedures/delete.ts`;
the removal has been in `lifecycle/delete.ts` since T11F. After its merge of main, `beginRemoval` is the one
place to set its column, or reopen can ask `removalBegun`. None of its files is changed here.

## Steps (one builder, opus; each reviewed on opus at high by an agent that did not see the work)

- **S1. The switch and the hourly part.** G1, G4 (hourly half), G5, points 5 and 6. Files:
  `packages/config/src/features.ts`, `packages/server/src/testing.ts`, `lifecycle/auto.ts`,
  `lifecycle/notice.ts`, `procedures/lifecycle.ts` (only the shared SQL), `test/lifecycle/*`.
- **S2. The point of no return.** G2, G3, G4 (deletion half), the switch under the lock. Files:
  `lifecycle/delete.ts`, `lifecycle/operations.ts` if the mark needs a helper, `test/lifecycle/*`.
  The race is proved with two real connections in both orders, held at the lock, never with a sleep.
- **S3. Documents.** RUNBOOK (switching on, trying it on one account, off, the race paragraph),
  ARCHITECTURE, DECISIONS, design part 11 section 2.12, THREAT_MODEL, HUMAN_TODO.

Existing tests run the job on a time 400 days ahead. They get the seam `databaseNow` and the feature
key by override; no assertion of theirs is loosened. The one that changes its meaning is "records
no_billing_user", by point 6; it is recorded in DECISIONS.

Each step: its own tests, then one full `pnpm verify` with exit 0. At the end: fable at high over the
whole diff with planted faults, `pnpm kpi:k1 --gate`, `node tools/checks/frozen.mjs --reviewed`, push,
draft pull request.

## Record

- 25 December 2026: premise corrected and sent to the chain session.
- 25 December 2026, 00:58 UTC: the chain session confirmed the premise, corrected orders 501 and 514,
  approved G1 to G4 and set the rules for the switch in point 8. The Deploy line and
  `docs/HUMAN_TODO.md` name that staff turn the key on; RUNBOOK's sentence on the bucket changes (S3).
- Baseline: 7 lifecycle test files, 91 tests, pass on unchanged code.
- Part 2: no branch has `login-second-factor.tsx` (386 heads swept). TUI01 plans it in its part B without
  a step (`claude/final-build-tui01-c`, `autobuild/handoff/TUI01/facts-account.md` section 3); the chain
  session was asked to say on the board that chain F builds it. Look at that branch again before the first commit.
