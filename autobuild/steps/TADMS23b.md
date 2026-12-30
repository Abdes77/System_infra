# TADMS23b · Closing and deleting a tenant, force

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1253, Q41.1202. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1253 Q41.1202`.

## Outcome

A tenant cannot be closed or deleted while money or an unknown account of it lies at a platform, unless a person forces it, and then
what is left is written where staff see it.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.15
  6.23 6.24 6.27 6.28 7.deposit-loss 8`
- with `req`: Q41.1253, Q41.1202 (the last bullet)
- `packages/server/src/advertising/managed/{leave,deposit-loss,deposit-store,request,tasks}.ts`
- `packages/server-admin/src/{procedures/tenants,lifecycle/delete}.ts` with TADS's and TADH's calls;
  `packages/server/src/index.ts` (what the staff side may import)

## Owns

- `packages/server/src/advertising/managed/{idle,force}.ts`, `packages/server/src/advertising/managed/index.ts`
- `packages/server/test/advertising/managed/{idle,force}.test.ts`
- `packages/server-admin/src/procedures/tenants.ts` (one call), `packages/server-admin/src/lifecycle/delete.ts` (the phase
  `check`, `deleteTenant`), `packages/server-admin/test/lifecycle/{delete,auto}.test.ts`, `packages/server/src/index.ts` (exports)
- `packages/server-admin/test/advertising/managed-closing.test.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`
  (a case)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `managedIdle(db)`: rows only, usable in the staff app, the codes of Q41.1253.
- The codes and their order are `idleCode` of `leave-rules.ts` (TADMS06b, part TADMS23c). For a tenant that billing closed, and after `force`, its
  accounts are given to it as `closed: true`.
- `left_minor` and `money_left`: the balance that was read when a reading proves it, else "at most" (contract section 6, point
  31). It is nobody's money until staff have looked.
- **The deletion that runs by itself is the usual way** (`packages/server-admin/src/lifecycle/delete.ts`, phases `check`,
  `retain`, `objects`, `purge`, `platform`): the tenant's rows are gone hours before `deleteTenant` runs, and nobody is there to
  be refused. So `rememberMoney` runs in the phase **`check`**, for every way of deleting: it reads the tenant's rows, writes
  `left_minor` to each slot and `money_left` without a tenant, and notes in the cursor that it did. A kill between the two is put
  right by doing it again; the amounts of the first time stand. It takes the place of the hold that TADMS05e put there
  (`ads_money`, `wait`): an automatic deletion then goes on; one by staff is refused by `managedIdle` as before. An account whose
  spending is not known: the whole of what was put in, "at most". `deleteTenant` called without the runner (the pruning tool) does
  the same first.
- **`campaigns_left`**, a further code of `managedIdle`, after `opening` and `money_out`: an account that is not `closed` has a
  campaign that is not confirmed `removed`. `tenants.close` starts leaving and refuses until that is over, some days as a rule,
  because the last days are booked first; staff who cannot wait use `accounts.close` with `force`. **When the tenant lacks a key
  that leaving needs** (`advertising.core`, `advertising.managed`, `advertising.<platform>`; billing takes them away from one that
  does not pay), its jobs send nothing and leaving would never end: the code is `keys_missing`, before `campaigns_left`, and its
  text says what helps: give the key back, or `force`. **A tenant that billing has closed already** (`tenant_billing.state`
  `closed`) has no jobs that could leave: for it the closing transaction closes every account as `force` does, and does not refuse
  with this code.
- **Every way to `closed` sets `closed_at` of the slot** (`force`, the closing transaction, `rememberMoney` in `deleteTenant`), with
  `watch_due_at` null. The tenant's row lies in another database than the slot: **the row commits first, then the slot** (contract
  section 6, point 28), and the same call again writes what is missing. From there the platform's job removes, caps and looks (point
  24). None of them sends anything. A slot in doubt without an external id cannot be looked at: when its account shows up in the
  manager's list, staff get `account_unknown`.
- `closeInTransaction(tx, …)` for `tenants.close`: what needs no platform is done there; `CONFLICT` with the code otherwise.
- `forceClose(tx, …)`: all writes in the staff transaction, nothing sent, nothing waited for, nothing written off; the slot stays
  `used` and loses its tenant. **From `unknown`** the slot becomes `used` with a null `external_id` and a null tenant (contract
  section 6, point 15), written by the staff role in the same transaction.
- `rememberMoney(tx, tenantId)` in `deleteTenant`, before the rows go and in the same transaction of the platform database:
  `leftMinor` per TikTok account into `left_minor` of its slot, and `money_left` without a tenant. The tenant's rows lie in another
  database: read them first, write in the transaction, and let the deletion fail when they cannot be read. `purgeTenantData` runs
  before it today: the order is yours to mend, and a second call after a failure must still know the amounts.
- An open `close_by_hand` of the tenant is written again without a tenant before its tasks go (Q41.1202).
- The task `money_left` ends with a note and clears `left_minor` of that external id only.

## Done when

- `idle.test.ts`: each code, `campaigns_left` for a paused campaign and for a removal that was not read back; closed accounts and
  `deposit_stuck` do not count
- after `force`, `tenants.close` of a tenant closed by billing, and `deleteTenant`: `closed_at` is set and the slot is due, on every
  platform
- `keys_missing` with each of the three keys off, `force` helps, and with the key back leaving goes on
- stopped between the two commits, for `force` and for `tenants.close`: the row is `closed`, the slot has no `closed_at`, no live
  campaign is removed; the call again, and in another run the sweep's function, sets it
- `force.test.ts`: from every state, from `unknown` with the slot as said (it counts, it is never "gone", the tenant may ask again),
  with the key off, for a closed tenant; an open deposit stays counted; the tenant comes back
- `an automatic deletion remembers the money`: closed 40 days ago, 500.00 `unknown`, last balance 480.00: ended `done`,
  `left_minor` and one task `money_left` for each account, the rows purged; killed after `check`, in `purge` and before
  `platform`: the same amounts; two accounts of which one is closed; `a deletion by staff is refused` with the code; `closed_at`
  stays the tenant's closing
- `managed-closing.test.ts`: `tenants.close` and `deleteTenant` with each code; timeline 6; a deletion that breaks off after the
  purge and runs again keeps the amount
- `attacks --step TADMS23b` and `pnpm test packages/server-admin` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/idle.test.ts packages/server/test/advertising/managed/force.test.ts
  packages/server-admin/test/advertising/managed-closing.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS23b`,
  `pnpm test packages/server-admin`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS23b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS23b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The procedure `accounts.close` (TADMS26).

## Review

By an agent that did not see the work, on Opus at high effort. Delete a tenant at the worst moment and look for its money
afterwards. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS18b: `balanceMinor` of `lossRoom` and `lossToReverse` is what lies there with every row of `a` in it. When a deposit back is found, pass a balance read after it left, or the older one less its amount; with the older balance the amount counts twice and the customer pays a loss of ours. A balance older than a deposit in leaves room that is too high until the next reading.
- TADMS18b (review): `lastPauseAt` null means that nothing was ever paused, and `leftMinor` then asks nothing of the pause. When campaigns still run (`force`) or the time of a pause is not known, pass `balance: null`, so that the difference stands. `lastDepositEndedAt` is the latest `ended_at` of the rows that are no `loss`.
- TADMS04: checks of 4121 that rows must satisfy besides the brief's: `waiting` and `held` have a tenant, `asked_at` and `seen_at`; every state but `waiting` has `taken_at`; `waiting` has no external id; `freed` has `freed_at` and `closed_at`; a `used` or `freed` row without an external id has no tenant (set both in one statement); `need_minor` stands with `need_at`; `left_minor` with `left_currency` and `left_at`; ids have 1 to 100 visible ASCII characters without a space.
- TADMS13a (review): `wantRequest` and `barRequest` write no audit row or event themselves; your change must.
- TADMS13a (review): `sending` has no way to `left`; `force` goes by `unknown`, and from `made`, `open` or a `refused` request with an account by `leaving`, as two moves in one transaction.
- TADMS05a: whoever writes `platform.ads_tasks` directly: `done` needs `done_at`; `done_by`, `answer` and `note` stand only on a done task; the open one is unique by the index `ads_tasks_open_key` on expressions, so `on conflict` must name `(coalesce(tenant_id, zero uuid), coalesce(platform, ''), code, subject) where state = 'open'`. `ads_task_put` refuses (23514) an open task that is for somebody else. `ads_task_end`'s `p_how` is stored as `answer`; null means that it ended by itself.
- TADMS05a: a test with many connections at once uses about 8 and closes them at once: the server allows 100 and test files run side by side.
- TADMS04 (review): `deleteTenant` holds the tenant's row from the places on. A deletion that stands after it is safe against a function that locks the tenant first, not against one that locks its own row first and then waits for the tenant's.
- TADMS04 (review): in one transaction call `ads_slot_take` before every other slot function, and never take places at two platforms in one transaction: the platform locks are held to its end, and two tenants in the opposite order would deadlock.
- TADMS12a: a request forced from `unknown` may have no platform id, but the task `close_by_hand` needs one as its subject.
- TADMS05c: `deleteTenant` writes `closed_at = now()` where it is null. For a tenant that billing closed days before, `since` then moves forward, and days that no look had read are never read. Set `coalesce(closed_at, <tenants.closed_at>, now())` instead, with a test.
- TADMS05c: staff who bring a closed tenant back by hand after 30 days must clear `closed_at` of its slot, or the job goes on removing its campaigns.
- TADMS05a (review): `ads_task_put` and `ads_task_end` now lock the tenant's row themselves, so they may be called in any number in a transaction. `ads_slot_used` and `ads_slot_free` do not: a transaction that calls one of them and then writes a task or takes a place must lock the tenant's row before (`ads_slot_take` or a task call first), or it can deadlock with `deleteTenant`.
- TADMS05a (review): a transaction that writes several tasks writes them in a fixed order (by code, then subject), and calls `ads_slot_take` before them. Tasks without a tenant have no tenant's row to lock, so there the order is all there is.
- TADMS00: `deleteTenant` still writes `closed_at = now()` for a tenant that billing closed earlier. TADMS05c found this and I left it to that step.
- TADMS00 (review): the staff transaction that closes accounts locks the tenant's row before its slots, and writes tasks last.
- TADMS05c (review): staff who bring a tenant back must clear `tenants.closed_at` as well as `closed_at` of its slots. (Since the merge of main `tenants.close` sets a new one at each closing; see below.)
- TADMS05c (review): a deletion that writes `close_by_hand` again without a tenant touches the same task rows as the end of a look (`ads_watch_note` ends the tasks of an account whichever tenant they name). Lock them in the order of their ids, and test both orders.
- TADMS05c: `deleteTenant` writes `closed_at = now()` where it is null. For a tenant that billing closed days before, `since` then moves forward, and days that no look had read are never read. `coalesce(closed_at, <tenants.closed_at>, now())` would mend it.
- Merge of main (24 December 2026): `deleteTenant` stands in `packages/server-admin/src/lifecycle/delete.ts`. The deletion is an operation of the lifecycle tick with the phases check, retain, objects, purge and platform; a tenant can be deleted automatically, a deletion stops (`not_closed`) when the tenant was reopened, and the tenant's own rows (deposits, balances, requests) are purged before `deleteTenant` runs: what this step needs of them must be read before the phase `purge`. `RETAINED_ON_DELETION` names tables that are kept as files.
- Merge of main (review): the deposits and balances are gone when `deleteTenant` runs, and `purge` may lie hours before it. `leftMinor` must be read before the phase `purge` and kept outside the tenant's tables (the cursor of the operation or the slot). The phase `check` is the place to refuse; an automatic deletion has nobody to answer to, so say what it does then (wait, or fail with an alert).
- Merge of main (review): main's `tenants.close` now sets a new `closed_at` when a reopened tenant is closed again. The note of TADMS05c (review) that it keeps the old one is out of date; the `closed_at` of the slots must still be cleared by whoever reopens a tenant.
- Merge of main (review): by the automatic deletion a tenant goes 30 days or more after its closing as a rule, so `closed_at = now()` on a slot that no look has dated skips that whole time. The repair noted by TADMS05c is needed before the job of TADMS24b runs.
- Merge of main (review): an operation that throws five times in a row ends as `failed`: a refusal is an answer of the runner, never a throw.
- TADMS05e: the hold stands at two places of `lifecycle/delete.ts`, `adsMoney` and `stoppedByMoney` in the phases `check` and `objects`: replace both, and keep that `objects` waits for a running export. The runbook's text on `ads_money` goes with it.
- TADMS05e (review): a deposit that a job writes after the last look and before `purge` is lost with the rows. `rememberMoney` in `check` must not be the last word: a closed tenant runs no job, so show that nothing can write one by then.
- TADMS18d: `blindSince` counts staff's word (`closed_by_hand_at`) only with `closed_at` set: whoever closes an account writes `closed_at` of its balance row, by a function in `deposit-store.ts`.
- TADMS06c (review): use the function of TADMS23a for `closed_at` of the balance row in `force`, in the closing transaction and for a tenant that billing closed.
- TADM merge of TADY (review): a deletion now settles prepaid advertising money after it asked for money at the platforms, and every deposit not refused for certain counts as such money until this step: check that the two fit, else no deletion pays back the prepaid money of a tenant that ever deposited.
