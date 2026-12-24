# TADSS15c · The claim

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
- **What may only refuse stands together**, one list of checks after `guardChanges` has allowed, where a later track adds one line
  (TADX asks there once more, TADP too). Build no hook and no option for it.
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

## Done when

- the plan without the keys, an override that takes one away, `restricted` with and without `readonly_features`, `shut`: a pause is
  claimed, a raise and a lower budget are not
- a start older than the last safety pause; one account with a held change: a raise waits, a pause and a lower budget go out,
  another account is free; a pause of basis `runner` in `approve` and `suggest`
- a second account is connected while a raise is ready: it waits and goes on after the first read; the same with a budget nobody can
  read
- a share that rises between the preview and the claim: the claim counts the new one
- two workers, a stop between read and commit, a limit lowered in flight, a refund during the claim, 50 raises of which one fits:
  each on real connections
- `month_turn`: Kiritimati and Pago Pago on the 1st: waits, then passes after the last midnight; the same in the middle of a month
  is `refused`; a pause goes through meanwhile
- the order of locks on every path; exposure with fifty tenants at the ceiling (its own database)
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/claim.test.ts
  packages/server/test/advertising/changes/exposure.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS15c` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS15c` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Sending (TADSS16), what follows a refusal (TADSS20a).

## Review

By an agent that did not see the work, on Opus at high effort. Draw the locks of claim, record, stop, budget and booking and look
for a cycle; then for a read before its lock. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15c | second look at the claim and exposure (money path, lock order), the share of lead finding in its locks and its total, what waits instead of being refused, and what a held account lets through, the feature and the stage at the claim (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15c'` |
```
