# TADPS11c · [after TADS] Moving money between platforms [REVIEW ON FABLE, see PLAN_NOTES]
Mark: after TADS. It needs of TADS `setAccountLimits`, `registerOutcomeFigures`, `share-port.ts` (`budgetShare`) and `shareMonths`
(both of its step TADSS12a), and the row locks of its claim order.

Requirements: Q41.1320, Q41.1311. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1320 Q41.1311`

## Outcome

When it is allowed and switched on, what a tenant's budget leaves for advertising moves once a month towards the platforms that
bring customers, by our own figures only, and never above it. Until then the rule stays off.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1302, Q41.1303, Q41.1311, Q41.1320, Q41.1321
- what part 39 asks, final since 22 December 2026: autobuild/specs/part-39/HANDOVER.md, or `git show
  6ff2da947:autobuild/specs/part-39/HANDOVER.md` while it is not in the checkout: "The port", "TADS" points 1 to 4 and 7, "TADP"
- packages/server/src/advertising/share-port.ts and the declaration of `shareMonths`
- packages/server/src/advertising/pace.ts (`splitLimits`), packages/server/src/advertising/policies/{format,store,rules}.ts
- packages/server/src/advertising/limits/budget.ts (`setAccountLimits`; read only) and the port of `registerOutcomeFigures`
- packages/ads-signals/src/split.ts; docs/design/part-41.md, A21

## Owns

- packages/server/src/advertising/policies/split-accounts.ts, packages/server/test/advertising/policies/split-accounts.test.ts,
  packages/server/test/advertising/policies/cases/split-accounts.json
- packages/server/src/advertising/policies/{store,job}.ts: the call
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/limits/**, packages/server/src/advertising/share-port.ts,
  packages/server/src/advertising/pace.ts
- packages/server/test/advertising/policies/cases/**, but for your own new file
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Two parts: `splitAccounts(input)`, pure, over plain values (total to divide, per account id, share, limit, what it spent this
  month, its present budgets, `dayPerMille`, whether staff set the limit, what we allotted in 28 days, leads and customers), and
  the reader that fills it. The cases for the pure part are written first, at least 15.
- **The total to divide is min(budget in force, ceiling) less `claimedMinor`, never below 0**: one budget of the tenant now also
  pays for lead finding (part 39). `claimedMinor` comes from `budgetShare()?.view(tx, months)` with `months = await
  shareMonths(tx, now)` of TADS, read once, in the transaction that sets the limits. **No port registered: the claim is 0**, and
  everything is as Q41.1320 says. It is the figure `setAccountLimits` refuses above; a refusal `over_budget` here is a defect.
- **Locks before `view` is called**, in TADS's order: the rows of `ads_settings`, `ads_months`, `ads_funding`; `view` then locks
  `finder_shares` itself; accounts, changes and objects only after it. `view` only reads, and nothing that locks is called
  between. A test records the statements and compares the order.
- `share-port.ts` and `shareMonths` are used, never written or copied. Tests register a port of their own with
  `registerBudgetShare` and take it away again.
- When: the first account day after the 1st of the tenant's first open account by id; the subject is the month, so the unique key
  holds it once. The decision row and `setAccountLimits` with `set_by` `planner` are **one** transaction.
- Fewer than 10 leads together, or no provider: `too_little_data`. Modes `approve` and `suggest`: `proposed_limits` with the
  numbers, alarm `rule_note`, nothing set. `splitLimits` answers `null`: nothing changes, `rule_note`. The figures of the row hold
  budget, ceiling, claim and total.
- Only our own figures (A21): what we allotted and the CRM's leads and customers by origin. A test reads the imports and finds no
  figure of a platform.
- docs/DECISIONS.md: one line, the correction of Q41.1320: "`split_accounts` divides min(budget, ceiling) less what lead finding
  claims (`claimedMinor`, part 39, HANDOVER.md), not the budget."

## Done when

- no port: as the spec, with the budget; a claim of 400 on 1,000: 600 divided; a claim above the budget: 0 to divide, floors do
  not fit, nothing changes and `rule_note`
- the share rises at the turn of the month: the accounts' limits fall, and the next account day of each gives cuts only, no raise
  and no start
- the rule off or not cleared: no limit moves, whatever the figures
- a stop at every write: both the row and the limits, or neither; two workers: once in the month
- staff limits stay; the sum of the limits is never above the total to divide; a lower limit puts no account over at once; two
  currencies: floors converted up, results down
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/split-accounts.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen`, `attacks --step TADPS11c` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS11c` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- How lead finding's share is decided or registered (part 39). The split TADS makes after a changed share.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code moves limits. Look
at: `split-accounts.ts`, which moves the limits of accounts: the total it divides, the locks before it is read, and that no sum
passes it. Both report files and the line `Reviewed on:`: contract section 2. A reviewer does not run the full `pnpm verify`
(contract section 1).
