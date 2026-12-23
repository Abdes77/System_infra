# TADSS15c · The claim

- Mark: needs TADK and TADH. Exactly: `guardChanges`, `worstCase` of `@erp/ads`; the bindings over the door. Read what TADSS01 wrote
  in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1136, Q41.1151, Q41.1158. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1136 Q41.1151
  Q41.1158`

## Outcome

A change is judged on what is true at that moment and marked as being sent, in one transaction that nothing can slip past.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 228 to 255, 321 to 332
- packages/server/src/advertising/limits/*.ts, changes/{journal,write}.ts, accounts/rows.ts; docs/ARCHITECTURE.md, the lock order
- packages/ads/src/guard.ts, the head comment and rules

## Owns

- packages/server/src/advertising/changes/{claim,fresh,effect}.ts, limits/exposure.ts
- packages/server/test/advertising/changes/{claim,exposure,effect}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `claimChange(db, actor, { changeId, now })` → `sending` with the change, its joined ones and the guard's figures; or what became
  of the row. Locks in the order of Q41.1151; a test records the statements of every path and compares the order. Rates, features,
  `ads_platform_state` and bindings are read before the locks, the stops again after them.
- Reasons to the journal: guard refusals are `refused`, but for these, which wait: `edit_rate`; `no_figures` and an old copy
  (`stale`, a read is queued); no funds yet for a `starting` tenant (`funds`); exposure (`exposure`, again after 30 minutes).
- **`total_cap` while the tenant's accounts stand in two calendar months at `now` is `waiting`, `month_turn`**, `next_at` = the
  midnight at which the last of its accounts enters the new month, plus one minute (NOTES section 8, TADK: the total is summed by
  calendar month). It is shown as "waits for the month to turn", raises no alarm and no failure count. If `total_cap` stands beside
  another cap or the accounts are in one month: `refused`. A pause passes at any time.
- **A change half done** (Meta and TikTok set an end day per ad group). `effect.ts`: `applyEffect(tx, change, steps, { sentAt,
  confirmedAt })` writes to mirror and budget days what the finished steps did, through `itemAfter` only (`end_day_moved` too); a
  campaign's end day is the latest of its ad groups. `settlePartial(tx, change)` calls it and answers `partial: false`. When the
  guard, a stop or a lower limit refuses a `partial` change, the claim does that in the same transaction and only then writes
  `refused`; without it the guard would keep the old end day and the next structure read would stop a managed account as
  `changed_outside`. TADSS16 uses the same function to record.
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

## Done when

- a share that rises between the preview and the claim: the claim counts the new one
- two workers, a stop between read and commit, a limit lowered in flight, a refund during the claim, 50 raises of which one fits:
  each on real connections
- `month_turn`: Kiritimati and Pago Pago on the 1st: waits, then passes after the last midnight; the same in the middle of a month
  is `refused`; a pause goes through meanwhile
- the order of locks on every path
- exposure with fifty tenants at the ceiling (its own database)
- 1 of 3 ad groups moved, then a refusal, a stop, a lowered limit: the guard counts the later end day, nothing is `changed_outside`
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/claim.test.ts
  packages/server/test/advertising/changes/exposure.test.ts packages/server/test/advertising/changes/effect.test.ts` passes, and so
  do the other commands of the plan for this step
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
| TADS | TADSS15c | second look at the claim and exposure (money path, lock order), the share of lead finding in its locks and its total (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15c'` |
```
