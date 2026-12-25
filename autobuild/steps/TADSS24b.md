# TADSS24b · Unpaid, closed, switched off

- Mark: needs TADK and TADH. Exactly: the feature keys; `advertisingSettled` meets TADY's hook in `delete.ts` when merged. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1143. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1143`

## Outcome

A tenant that cannot pay, is being closed or deleted, or loses the feature does not go on advertising, and a stop works at every
stage and in every plan.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/platform/{0641_billing_state,0644_billing_notices}.sql;
  packages/server/src/middleware/{allowance,stage}.ts; `transport/reduces.ts` (TADHS16e) when it is in `main`
- packages/server-admin/src/procedures/tenants.ts (`tenants.close`), lifecycle/delete.ts (`deleteTenant`, moved there with `main`) and lifecycle/auto.ts (who else closes or deletes)
- packages/server/src/advertising/watch/job.ts, core/state.ts, changes/stop.ts; packages/jobs/src/run.ts (what is skipped)

## Owns

- packages/server/test/advertising/watch/{stages,every-stage}.test.ts, jobs-account.test.ts
- packages/server/src/advertising/watch/lifecycle.ts
- packages/server/test/advertising/watch/lifecycle.test.ts
- packages/server-admin/src/procedures/tenants.ts and lifecycle/delete.ts: one call each (in `deleteTenant` itself, so that the automatic deletion asks too),
  packages/server-admin/test/advertising/lifecycle.test.ts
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
- **What is open ends by itself without the feature** (TADHS16e lets those reads out): the pauses are read back (TADSS17), the last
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

## Done when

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
- `pnpm test packages/server-admin` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch/lifecycle.test.ts
  packages/server/test/advertising/watch/stages.test.ts packages/server/test/advertising/watch/every-stage.test.ts packages/server/test/advertising/jobs-account.test.ts
  packages/server-admin/test/advertising/lifecycle.test.ts` passes, and so do
  the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS24b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS24b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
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
