# TADSS24b · Unpaid, closed, switched off

- Mark: needs TADK and TADH. Exactly: the feature keys; `advertisingSettled` meets TADY's hook in `delete.ts` (in `main` since 30 December 2026). Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1143. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1143`

## Outcome

A tenant that cannot pay, is being closed or deleted, or loses the feature does not go on advertising, and a stop works at every
stage and in every plan.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/platform/{0641_billing_state,0644_billing_notices}.sql;
  packages/server/src/middleware/{allowance,stage}.ts; `transport/{reduces,read-back,figures-read}.ts` (TADHS16e, TADSS07e)
- packages/server-admin/src/procedures/{tenants,delete,reopen}.ts (`tenants.close`, `tenants.delete`, `tenants.reopen`); lifecycle/delete.ts: its head comment, `endWritesUnless`, the phases `check`, `retain` and `objects`; lifecycle/open-refunds.ts (**the pattern**), lifecycle/auto.ts
- packages/db/src/purge.ts (`closeTenantUnless`); packages/jobs/src/account.ts (the comment on `settles`)
- packages/server/src/advertising/watch/job.ts, core/state.ts, changes/stop.ts; packages/jobs/src/run.ts (what is skipped)

## Owns

- packages/server/test/advertising/watch/{stages,every-stage}.test.ts, jobs-account.test.ts
- packages/server/src/advertising/watch/lifecycle.ts
- packages/server/test/advertising/watch/lifecycle.test.ts
- packages/server-admin/src/advertising/settled.ts; packages/server-admin/src/procedures/{tenants,delete}.ts, one call in procedures/reopen.ts, and lifecycle/delete.ts (the runner, not `deleteTenant`: the replan of 29 December below);
  packages/server-admin/test/advertising/lifecycle.test.ts, the list of `test/tenant-access/logged.test.ts`
- packages/server/src/advertising/changes/pause-job.ts and jobs.ts: the daily net; packages/server/test/jobs/accounts.test.ts (its schedule)
- packages/server/src/index.ts: the exports the staff side needs

## Do not change

- What T11F, T20E and TADY wrote in those files.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Stage `restricted` or `shut`: the next watch stops the tenant (`stopped`, reason `unpaid`); back at `ok` it may start again, not
  by itself.
- `tenants.close`: `CONFLICT` `advertising_running` while a campaign of ours may be active or a change is in flight, and makes the
  staff stop itself, so that a second try a minute later works.
- `advertisingSettled(db)`; else `advertising_not_settled`, the code TADY uses.
- **Stopping never depends on the billing stage or the plan** (decision of the chain session, 23 and 25 December; contract section 8 has
  the whole of it, and Q41.1143 is corrected; a DECISIONS line with the reason: the old rule stood only because the door stopped with the key).
- **A feature lost while campaigns run** (`advertising.core`, taken by the plan or an override): the next watch, at most 3 hours
  later, stops the tenant itself with `stopIn`, cause `stopped`, reason `feature_off`, and raises the alarm `feature_off_running`.
  Only a key of one platform, or `advertising.managed`, lost: `stopIn` for the accounts that need it, the same reason. The keys an
  account needs are those the door asks for. The key back: it may start again, not by itself.
- **Told once**: the alarm and `advertising.stopped` (TADSS27) hang on the transaction that makes the stop, not on each look. **TADS
  books, moves and refunds nothing because of it**: the money received stays in the tenant's funds under the usual rules of TADY.
- **A trial that ends unpaid closes the workspace without `tenants.close`** (`platform_api.billing_advance`, 0644), and jobs of a
  closed tenant do not run; `trial_readonly_days` may be 0. So the watch also stops a tenant whose `billing_state` has a `close_at`
  less than 48 hours ahead, reason `unpaid`.
- `stopped` and `unpaid` come from `billing_state`; a stage is `ok`, `past_due`, `restricted` or `shut`. In `past_due` advertising
  goes on.
- **What is open ends by itself without the feature**: the pauses are read back (TADSS07e, 17), the figures leave (TADSS07e), the last
  days are read, settled and booked (TADSS22b, 22c), and then `advertisingSettled` is true and nothing is read any more. Only when
  the door refuses a read: it stays unsettled, which is said and not guessed, with one alarm to staff; giving the key back by an
  override is then the way, and starts nothing.

**Replan of 25 December 2026** (it wins over the lines above):

- `main` has eight keys `advertising.*`; `advertising.text` is TADW's and is asked by no stop.
- **The feature key off: contract section 8 is the rule**, decided on 25 December 2026, and Q41.1143 of the spec says it now. The same `stopIn` as for unpaid, reason `feature_off`; **every change it writes is `set_status` `paused`, none is `removed`**, no budget and no end day. The alarm `feature_off_running` stands from
  that stop until each pause is confirmed, and again once a day while one is not (a pause that fails, an account nobody can stop: TADH-F8).
- Coming back is `start` alone (TADSS19d), as after `restricted`: terms, stage, money anew. Off and on between two watch runs: nothing.
- **Attack case A4-20** says "no request is sent for T1" and that only the end day protects: the rule of before. This step changes that one case: from the next watch on only pauses leave, nothing is spent after them, a raise and a read of structure stay in, the month ends lower. Stricter; a DECISIONS line, and the reviewer checks that
  nothing else in the file changed.
- After the key of one platform is back, `start` brings its accounts on again (TADSS19d): the stop of an account holds its reason `feature_off` for that.

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above). There are **two** closings, and each has its own place:

1. **Closed for its people: `tenants.close`** (procedures/tenants.ts) still sets `platform.tenants.status` in one platform transaction. Our refusal stands **before** that transaction, for it reads the tenant's own database and must hold no lock of the platform meanwhile: a workspace with a row in `platform.ads_due` or `ads_routes` is asked, any other never advertised and is not.
   May a campaign be active, or is a change in flight: the staff stop is made and committed, then `CONFLICT` `advertising_running`. No answer from the database: refused (`advertising_unreadable`), never read as "none". **After** the closing is committed it is asked once more: what began in between gets its pause then, which leaves because `advertising.pause` settles.
2. **Closed for writes: `closeTenantUnless`** (packages/db/src/purge.ts), the last question before the first removal of a deletion, called by `endWritesUnless` of lifecycle/delete.ts. Our settling stands **there**, beside the open refunds and in their form: `advertisingSettled(tx)` answers `kept: 'advertising'`, the closing is undone with its transaction, the mark is taken back, what
   is kept is written anew (`keepAgain(1)`), and the deletion **waits** an hour and asks again. It neither fails nor is cancelled. It is asked in `check` too, before Stripe is told anything, and in `retain` and `documents` while it waits. An earlier deletion that closed the database for good (`sealed`): counted and named in progress, result and audit row, and it goes on, as for refunds.
   - **Not in `deleteTenant`**: that runs in the last phase, when the rows are gone, so the question would always say "settled". The runner covers staff's deletion and the automatic one.
   - `advertisingSettled` therefore takes `Pick<TenantReadTx, 'query' | 'tenantId'>` and only reads: that transaction is read only, holds the tenant's hosting lock and ends after 10 s. No lock, no request, no second connection.
   - `tenants.delete` asks before it makes the operation, as for posted documents: `CONFLICT` `advertising_not_settled`, and staff ask again later. TADY's hook has the same code and the same places.
   - The progress says `waitingFor: 'advertising'` and since when; TADSS24a's rule tells staff after 30 days.

- **What settles in a closed workspace: contract section 8.** `advertising.pause` and `advertising.read-figures` have `settles` since 19c and 22b. This step adds the net: the schedule `advertising.pause.daily`, 86,400 s, no `due`, `mayWait: true`; its name joins `payments.daily` in the exact list of `packages/server/test/jobs/accounts.test.ts`. **Why they settle**: `billing_advance` closes a trial that ended
  unpaid without asking us, and a schedule with `due` never names a closed workspace. Without this a pause that failed at that moment would be tried by nobody, and the last days would keep refund and deletion waiting for ever. Spending must be able to stop after a workspace is unpaid or closed (Q41.1143). Both only pause or record; nothing else of ours runs there.
- A change still in doubt when the workspace is closed is not sent again. The daily run raises `change_stuck` for it, and it counts as not settled: staff open the workspace again or decide it.
- `jobs-account.test.ts` is strict from the start: `account` and the check `job-account` are in `main`.
- **Depends on TADSS07e**: without the keys the pause is read back and the last days are read through the real door, each for its named purpose (contract section 8); "the feature gone for good" below is proven that way.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- `main` then has nine keys `advertising.*`. **`advertising.funds` is asked by no stop of ours**: without it TADY charges nothing more, ends collection after 7 days and says `ended`; that pauses the managed accounts (19d, 23). Until then the money that was paid may be spent.
- **Settled means booked to TADY's last day.** `advertisingSettled` asks `lastDayToBook` (22c) for every managed account, closed ones too. When the money's stop comes later than ours it is asked anew and is true again once those days are booked with 0.
- **Order in a deletion**: TADY's `settleFunds` (lifecycle/open-funds.ts) stands in `check` already and is asked **first**, for it ends collection, and only then there is a last day; ours second, in the same visit, so neither waits for the other for ever. In the closing transaction both are asked: `fundsUnsettled(tx, now)` and `advertisingSettled(tx)`. One reason, one wait: `waitingFor: 'advertising'`, the constants and the hour are TADY's and are used, not
  built twice. `advertising_not_settled` is the code of both; `advertising_refund_open` is TADY's alone.
- `tenants.delete`: TADY answers `CONFLICT` with the reason **after** the operation was made, and it goes on by itself. Ours follows it: no question before the operation (this replaces "asks before it makes the operation": a refusal before it would keep TADY's settling from ever beginning).
- TADY's docs say that no job of TADS runs in a closed workspace. Two do (contract section 8), so the last days are booked after a closing too. TADY's daily closing job ends collection there and its event reaches nobody (`advertising.money` does not run): **the daily run of `advertising.pause.daily` queues `advertising.read-figures` while `lastDayToBook` is later than `booked_through`**, which is this case.
- `jobs-account.test.ts` knows TADY's two jobs (contract section 8). In `packages/server/test/jobs/accounts.test.ts` `advertising.funds-closeout` stands already in the lists of what settles: ours are added beside it.

**Opened again (`tenants.reopen`, in `main` since 30 December 2026):** it changes the status and the billing state, asks nothing of ours and sends waiting events again; our due rows and routes stayed, so the watch and apply run at once. **So no closing may leave a tenant in `starting` or `on` without a noted stop**, or a start that stood ready, or a safety pause that ends by itself (23b), would spend again without a person:
`tenants.close` makes the staff stop whenever the state is not `off`, also with nothing active (then it closes in the same call); the daily run in a closed workspace notes `stopIn` for the tenant (`stopped`, reason `closed`) when none is noted. Opening ends no stop: a staff stop is ended by staff's `tenant.start` (26a), any other by the customer's `start`; the report has this sentence for the runbook (TADSS33).

**The case those two do not reach: closed by `billing_advance` while the stop of the 48 hours before had failed, and opened again before the first daily run. The safe side is built: `tenants.reopen` notes the stop itself, before it opens.** Nothing of ours is left to chance or to the order of two jobs; nothing spends again without a person who says so about advertising (opening the workspace is not that).
- **Before** its platform transaction, never after the commit: the watch and apply run as soon as the workspace is open. Asked only when the workspace is `closed` now and has a row in `platform.ads_due` or `ads_routes`, as in `tenants.close`. Its state is `starting` or `on` and no stop is noted: `stopIn` for the tenant (`stopped`, reason `closed`), committed; then it is opened.
- The workspace is open (an old page, a second click): nothing is asked and nothing written, or a wrong click would stop a paying customer. The call is refused later for another reason (`until`, `restore_open`): the stop stays noted, which costs nothing in a closed workspace.
- The tenant's database does not answer or the stop cannot be written: `CONFLICT` `advertising_unreadable`, and the workspace **stays closed**; never "none". Is it closed for writes by a deletion, the transaction answers `deletion_started` as before.
- One function of ours, called in one line; nothing else in reopen.ts changes. The daily run keeps its own note: it stops the spending of a workspace that nobody opens.

## Done when

- **closed and opened again**, by `tenants.close` and by `billing_advance`, with a start that stood ready, a pause `blind` or `limit` whose cause has ended, and no active campaign: after `tenants.reopen` and ten rounds of the real runner nothing but reads and pauses left; then staff's `tenant.start` or the customer's `start` brings it back
- **opened again before the first daily run**, closed by `billing_advance` after a watch that failed for the whole 48 hours, in `on` and in `starting`, with a start that stood ready, a paid budget and a campaign that still runs: the stop stands before the workspace is open, the campaign is paused, the start never leaves in ten rounds of the real runner. The tenant's database away: refused, still closed.
  `tenants.reopen` on an open workspace that advertises: refused as `stale`, its state and its campaigns untouched. One that never advertised: its database is not asked. Planted faults: the call taken out of reopen.ts, and the call after the commit, each turn a case red
- **with TADY's real money**: a plan without any key of advertising, the workspace closed by `billing_advance`, and a deletion asked for, each with 400.00 left and one account closed earlier: the last day of every account is booked, 0 included, `isSpendOpen` is false 7 days after the money's stop, the refund goes out on its own day and not on the 35th, the deletion goes through; the key `advertising.funds` alone gone: no stop of ours before the 7 days, then the managed accounts pause
- **`every-stage.test.ts`, through the real job runner** (`runJob` of `packages/jobs` with a queue, never the watch's own function; it knows nothing of how another chain names jobs, and a later merge of `main` runs it again): a workspace in `restricted`, one in `shut` and one without the key, each with a running campaign: **after one round of the runner the pause
  has reached the simulated platform**. In the same three: a start, a higher and a lower budget, a later end day and a cap that stand ready are sent by no round; the eight jobs of the table in contract section 8 each run and end; `advertising.apply` with a start that stands ready and `advertising.money` with money that arrives start nothing there; `jobs-account.test.ts` as contract section 8 says, with a planted job that is missing in the table
- **off and on**: the key gone for one watch run and back: paused, and nothing runs before `start`, which refuses with old terms and without money; gone and back between two runs: nothing paused, nothing written; the report names the interval
- **two planted faults are found**: a key off whose campaigns go on, and a pause that is sent as a removal; the customer's own `stop` without the key: procedure, job, claim and door, until the simulated platform says paused
- **`stages.test.ts`**, a table: stage `ok`, `past_due`, `restricted`, `shut`, a trial 40 hours before its close, each with a policy
  without and with `readonly_features` that names no advertising key; the plan without the keys; an override that takes them:
  `advertising.stop`, the pause of the watchdog and a safety pause each reach the simulated platform, and a raise, a lower budget,
  an end day and a cap of the same workspace do not. Built with real plans, policies and dates, not with a faked list. If the
  exemption of the door is not in `main`, the report says so (`Differs:`) and the step is BLOCKED, not weakened
- a feature lost: one stop, one alarm, one notification over ten watch runs; the funds, the port's calls and the bookings are the
  same before and after; one platform's key lost: only its account stops; **the feature gone for good, 10 simulated days: the pauses
  are read back, every spent day is booked, `advertisingSettled` is true without anybody's help, and after that no request leaves**;
  with a door that refuses reads: unsettled, one alarm
- the watch of a tenant at each stage; close refused, then done after the pauses; delete refused with a day not settled
- **closed by `billing_advance` with a pause the platform refuses for an hour**: through the real runner and schedules the pause arrives after the closing, the last days are read and booked, `advertisingSettled` becomes true, and no other request leaves, no start that stood ready, no cap, no lower budget; the pause's job lost: the daily run finds it; a campaign that runs without any pause: paused by that run; the watch, apply, money and end-day
  jobs do nothing there; two planted faults are found: `advertising.pause` with `records`, and a start that leaves in a closed workspace
- **closing and deletion**: a start that commits between the question of `tenants.close` and its transaction is paused after it; the tenant's database away: refused, nothing changed; a workspace that never advertised is closed without its database being asked; an automatic deletion with an unbooked day: it waits, its Stripe subscriptions are not cancelled, no row is gone, and it goes on once the day is booked; a day that becomes unsettled
  between `check` and the line: the closing is undone, the workspace takes writes again, and later everything is kept once more; an earlier deletion that sealed the database: it goes on and names the number. Planted fault: the question asked in `deleteTenant` alone turns a case red
- `pnpm test packages/server-admin` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch/lifecycle.test.ts
  packages/server/test/advertising/watch/stages.test.ts packages/server/test/advertising/watch/every-stage.test.ts packages/server/test/advertising/jobs-account.test.ts
  packages/server-admin/test/advertising/lifecycle.test.ts` passes, and so do
  the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS24b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Texts of the runbook (TADSS33).

## Review

By an agent that did not see the work, on Fable at high effort. Close, delete and lock a tenant in the middle of every state. A
reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: `tenants.close`, `delete` and unpaid tenants (money path, isolation); **permissions: that a stop works at every stage and without the feature, and that nothing else does**. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS24b | second look at `tenants.close`, `delete` and unpaid tenants (money path, isolation); **permissions: that a stop works at every stage and without the feature, and that nothing else does** (independent review done on Opus at high) | `git log --oneline --grep '^TADSS24b'` |
```
