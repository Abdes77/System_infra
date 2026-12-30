# TADSS15c · The claim

> **DO NOT BUILD YET** (25 December 2026). The cap rule of contract section 12 (sixth round) is argued, but the runs on its last text are missing (`autobuild/PLAN_REVIEW.md`, "Round six"). The orchestrator takes this line out when both models are at 0 and every planted fault is found.

- Mark: needs TADK and TADH. Exactly: `guardChanges`, `worstCase` of `@erp/ads`; the bindings over the door. Read what TADSS01 wrote
  in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1136, Q41.1151, Q41.1158. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1136 Q41.1151
  Q41.1158`

## Outcome

A change is judged on what is true at that moment and marked as being sent, in one transaction that nothing can slip past.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/middleware/{allowance,stage}.ts
- autobuild/steps/TADS-part-a.md, A: `ErrorVerdict`, points 2 and 3; E (Q41.1576, 4)
- docs/design/part-41.md lines 228 to 255, 321 to 332
- packages/server/src/advertising/limits/*.ts, changes/{journal,write}.ts, accounts/rows.ts; docs/ARCHITECTURE.md, the lock order
- packages/ads/src/guard.ts, the head comment and rules

## Owns

- packages/server/src/advertising/changes/{claim,fresh}.ts, limits/exposure.ts
- packages/server/test/advertising/changes/{claim,exposure}.test.ts
- packages/server/src/advertising/changes/journal.ts: `raising` in `SET_COLUMNS.sending`, the cancel reason `overtaken`; changes/checks.ts (TADSS07d): the list is used

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `claimChange(db, actor, { changeId, now })` → `sending` with the change, its joined ones and the guard's figures; or what became
  of the row. Locks in the order of Q41.1151; a test records the statements of every path and compares the order. Rates, features,
  `ads_platform_state` and bindings are read before the locks, the stops again after them.
- Reasons to the journal: guard refusals are `refused`, but for these, which wait: `edit_rate`; `no_figures` and an old copy
  (`stale`, a read is queued); no funds yet for a `starting` tenant (`funds`); **`unknown_budget` (`stale`): judged again after
  every complete structure or figures read, never final** (TADSS14b tells the tenant why); `no_figures` of an account that was never
  read (`stale`), taken up as soon as that read is complete; exposure (`exposure`, again after 30 minutes).
- **`total_cap` while the tenant's accounts stand in two calendar months at `now` is `waiting`, `month_turn`**, `next_at` = the
  midnight at which the last of its accounts enters the new month, plus one minute (NOTES section 8, TADK: the total is summed by
  calendar month). It is shown as "waits for the month to turn", raises no alarm and no failure count. If `total_cap` stands beside
  another cap or the accounts are in one month: `refused`. A pause passes at any time.
- Exposure (Q41.1136): `ceil` of (`fundsNeededMinor` less what is spent) in US cents with the rate up, `ads_exposure_put` before the
  commit; no rate: `exposure`.
- A raise needs figures under 24 hours old and budget, status and end day read under 60 minutes ago (`fresh.ts`).
- One change (with its joined ones) is judged at a time, never the whole list.
- The lock order of Q41.1151 has one row more after `ads_funding`: `finder_shares` (through `budgetTotal`, TADSS12a), then accounts,
  changes, objects. The tenant's lock is `lockSettings`.
- **What may only refuse stands together**: `CLAIM_CHECKS` of changes/checks.ts (TADSS07d), asked after `guardChanges` has allowed; a later track adds one line (TADR, TADX, TADP). No pause, no removal and nothing
  that `lowers` is ever given to it, nor what `endPlan`, the watchdog or a stop writes. Build no other hook.
- In mode `approve` the kernel answers `needs_approval` for a pause of basis `plan` too; only basis `safety` passes (so A5-17 uses
  one). A7-5 (`total_cap` in two months) is yours: read what TADSS01 found; the case stays.
- **`holds: 'account'`** (Q41.1519, 3): while a change of the account is `waiting` with `holds_account`, no other change of it but a
  lowering one is claimed: it waits (`account`). Not stored anywhere else.
- A `partial` change that is refused is settled by `settlePartial` (TADSS15d) in the claim's own transaction. For `open_group` the
  group is then paused.
- Basis `runner` passes the modes: a pause with it goes through in `automatic`, `approve` and `suggest`.
- A cap that is under way (`isCapUnderWay`) is not refused by a stop: it waits (`account`), and TADSS17's read-back of it goes on,
  because reading is never stopped. No new `cap` request leaves while the stop stands.
- A `set_status` `active` written before the last safety pause of its campaign is `refused` (`overtaken`); a newer one is judged.
- **The feature and the stage are asked here, for every change** (contract section 8), before the locks: `tenantAllowance`
  (packages/server/src/middleware/allowance.ts) of the runtime row, so that the plan, an override and a policy's `readonly_features`
  all count. Without `advertising.core` or a key the door asks for that account, or in stage `restricted` or `shut`: only a pause or
  a removal is claimed; everything else, a lower budget too, waits (`account`).

**From the finished steps (23 December 2026, chain C):**

- A change that was sent before cannot become `proposed`; it throws. When the guard answers `needs_approval` for one that came back by `again`: refuse it (settled first when partial) or let it wait.
- A first cap of Meta that must wait because no spending is known (`stale`) is decided here, before `sending`: out of `sending` only the reasons `account` and `edit_rate` are allowed.
- Every new "for update" goes into LISTED of test/advertising/locks.test.ts, a new table into its ORDER, and every new path that locks or writes two of the tables gets a case there, also when it locks by an update alone. (Review of TADSS00.)
- Every statement over many rows gets a case in test/advertising/linear.test.ts. It joins nothing row by row: what it needs is read into an array or a hashed "in". (Review of TADSS00.)
- (on line 47) The order is ads_settings, ads_months, ads_funding, finder_shares, ads_limits, ads_accounts, ads_changes, ads_objects (docs/ARCHITECTURE.md, "One order of locks"). (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- **The watchdog is asked before a raise leaves** (TADK, point 20): after `guardChanges` has allowed a raising change, `watchSpend` with
  the same input and this change in `inFlight`; an account with the verdict `pause` holds it back: `waiting`, `limit`, and `watch` is
  made due. First in the list "what may only refuse".
- **What it does to spending** is `effectOfChange(input, change, capFacts)` here: `capEffect` (TADSS13b) for a cap, `spendEffect` of `@erp/ads` for everything else, with the very input that is judged (contract section 13), kept as `guard.effect` and `raising` (contract section 13). Fresh copies, the watchdog's look and
  the exposure are asked for `raises` alone. `guard.spentMinor` of a cap is what it was worked out from.
- **Two months at once** is `total_cap` with `worstCase` null; with a figure it is a real cap (tried on the kernel with A7-5).
  `largestBudget` is not asked in those hours, and nothing is lowered or paused because of them (15).
- A start whose create only waits, was suggested or refused is `not_ours` in the kernel: it waits (`parent`) before the guard is asked,
  and is judged once the create is applied (14). A campaign whose budget was lowered while it was paused is started only after the day
  of `since` (24). At LinkedIn neither budget nor end day is claimed while the ad group is still to be made (24). Never two changes that
  can spend of one campaign in flight; a pause does not wait for them.
- **The exposure holds the platform's fee** (contract section 11): `exposureCents` in limits/exposure.ts, one function for here and
  TADSS20a: what may still be spent, plus `platformFeeOn` with the dearest rate of the tenant's managed platforms, then to US cents,
  each rounded up. Q41.1136 says nothing of it; a DECISIONS line.
- **A cap is claimed only while `capMayLeave`** (TADSS13b, contract section 12, 3) says so on the **newest complete reading at this moment**, which also goes into `facts.cap`, with what the other accounts' caps leave; else cancelled (`overtaken`), and `end_days` made due. A cap that meets a stop here is
  `cancelled`, `stopped`, not `refused`. One under way is never asked it. **While its platform is not confirmed no cap is claimed, a lower one neither** (`effectOfChange` null: `waiting`, `limit_unknown`, `next_at` in 60 minutes). No start and no raise of a managed account is claimed while the caps do not fit, while a managed account of the tenant has a sign, or on a cap reading older than `RAISE_READING_MINUTES`: `waiting`, `funds`.
- `malformed` of the input (TADSS13) raises `account_malformed`; a cut that passes unjudged there (25) is still sent.
- `protectionOf` (TADSS13c, contract section 12) is asked for every start and raise of a managed account; unknown: **held, never refused** (`waiting`, `limit_unknown`), and in the same transaction `refresh` of the platform's balance is called, never for a pause or a lowering.
- **What a null of the verdict means for the exposure**: `worstCase` null: nobody knows, so the tenant counts **at its ceiling**, never at 0; `fundsNeededMinor` null inside a `worstCase`: there is no managed account, so 0 (`fundsNeeded` answers `none`).
- **From 07d:** a check that throws cannot be written as `waiting` in the claim's own transaction (the driver commits none in which a statement failed): `askChecks` throws `ClaimCheckError`; the claim catches it and writes `error.hold` in a second transaction. Uncaught, nothing is sent, but the change does not wait either: test both.

## Done when

- **an unknown protection holds**: a start and a raise wait `limit_unknown`, `refresh` is called in the same transaction, a pause and a lowering beside them leave, `balanceRead` wakes the start and it leaves; `refresh` throws: held all the same, nothing leaves. Planted fault: held read as refused
- **a cap that stands too high never meets a running campaign** (contract section 12, 3): all campaigns of a managed account are paused, a refund leaves its cap above the money; `set_status active` by a person, by going on and by the runner: each waits (`waiting`, `funds`), the lowering cap is claimed first, then the start leaves. Planted fault: the check taken out turns it red
- `effect` and `raising` of every action kind compared with what `guardChanges` refuses at 0.01 received (contract section 13); a cap above, at and below what the one in force leaves, and beside an unknown one: a raised one is held by a check and by the watchdog, a lowered one by neither (**both faults planted**); a cap of a platform that is not confirmed, higher, lower and equal: held each time, and claimed once it is (planted: the fact ignored); a start with a cap reading of 61 minutes, and one while another account has a sign; two raises written in one run: the second was worked out beside the first, both leave; a cap under a stop: `cancelled`, and after going on the same cap is written again; a cap of a second
  account that fits only after the first is lowered waits for it; a copy that is old because reads failed: a raise waits, `stale`; and: a raise the guard allows and the watchdog does not: nothing leaves, the watch is due; a budget "cut" that starts a Google month anew
  is stored as raising; an older, higher cap after the money went back: cancelled; the exposure of one tenant at 5 % and at 10.7 %; a
  start whose create was refused; and: the plan without the keys, an override that takes one away, `restricted` with and without
  `readonly_features`, `shut`: a pause is claimed, a raise and a lower budget are not
- a start older than the last safety pause; one account with a held change: a raise waits, a pause and a lower budget go out,
  another account is free; a pause of basis `runner` in `approve` and `suggest`
- a second account is connected while a raise is ready: it waits and goes on after the first read; the same with a budget nobody can
  read; a share that rises between the preview and the claim: the claim counts the new one
- two workers, a stop between read and commit, a limit lowered in flight, a refund during the claim, 50 raises of which one fits:
  each on real connections
- `month_turn`: Kiritimati and Pago Pago on the 1st: waits, then passes after the last midnight; the same in the middle of a month
  is `refused`; a pause goes through meanwhile; the order of locks on every path; exposure with fifty tenants at the ceiling (its own database)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/claim.test.ts
  packages/server/test/advertising/changes/exposure.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS15c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Sending (TADSS16), what follows a refusal (TADSS20a).

## Review

By an agent that did not see the work, on Fable at high effort. Draw the locks of claim, record, stop, budget and booking and look for a
cycle; then for a read before its lock. Then send an old cap after a refund. A reviewer does not run the full `pnpm verify` (contract
section 1).

**`adsAlarm` is never called by who holds the tenant's row** (review of TADSS05d): its count has no time limit and would wait for the caller itself. Collect the alarms and raise them after the commit.
The claim's catch calls `adsAlarm('our_mistake', error.at)` for a `ClaimCheckError` after the transaction that writes `error.hold`; `askChecks` itself only writes the line.


**On `fable`/`high`** (contract section 2). Look first at: the claim and exposure (money path, lock order), the share of lead finding in its locks and its total, what waits instead of being refused, and what a held account lets through, the feature and the stage at the claim. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15c | second look at the claim and exposure (money path, lock order), the share of lead finding in its locks and its total, what waits instead of being refused, and what a held account lets through, the feature and the stage at the claim (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15c'` |
```
