# TADPS11c · [after TADS and the list for Q41.1320 from the chain session] Moving money between platforms
Mark: after TADS and the list for Q41.1320 from the chain session. It needs of TADS `setAccountLimits` and
`registerOutcomeFigures`, and the chain session's list of what part 39 asks: the split must use the tenant's budget less lead
finding's share.

List: not received

The orchestrator replaces that line with `List: received <date>, <where it stands>` when the chain session has sent it, puts its
points under "Interfaces and what is settled", and runs `ab.mjs replan`. The gate (`list`) refuses the step before that.

Requirements: Q41.1320, Q41.1311. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1320 Q41.1311`

## Outcome

When it is allowed and switched on, a tenant's budget moves once a month towards the platforms that bring customers, by our own
figures only, and never above the budget. Until then the rule stays off.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1302, Q41.1303, Q41.1311, Q41.1320, Q41.1321
- the list named above
- packages/server/src/advertising/pace.ts (`splitLimits`), packages/server/src/advertising/policies/{format,store,rules}.ts
- packages/server/src/advertising/limits/budget.ts (`setAccountLimits`; read only) and the port of `registerOutcomeFigures`
- packages/ads-signals/src/split.ts; docs/design/part-41.md, A21

## Owns

- packages/server/src/advertising/policies/split-accounts.ts, packages/server/test/advertising/policies/split-accounts.test.ts,
  packages/server/test/advertising/policies/cases/split-accounts.json
- packages/server/src/advertising/policies/{store,job}.ts: the call
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/src/advertising/limits/**, packages/server/src/advertising/pace.ts
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Two parts: `splitAccounts(input)`, pure, over plain values (total to divide, per account id, share, limit, what it spent this
  month, its present budgets, `dayPerMille`, whether staff set the limit, what we allotted in 28 days, leads and customers), and
  the reader that fills it. The cases for the pure part are written first, at least 15.
- The total to divide is what the list says (the tenant's budget less lead finding's share), read in one place, inside the
  transaction that sets the limits.
- When: the first account day after the 1st of the tenant's first open account by id; the subject is the month, so the unique key
  holds it once. The decision row and `setAccountLimits` with `set_by` `planner` are **one** transaction.
- Fewer than 10 leads together, or no provider: `too_little_data`. Modes `approve` and `suggest`: `proposed_limits` with the
  numbers, alarm `rule_note`, nothing set. `splitLimits` answers `null`: nothing changes, `rule_note`.
- Only our own figures (A21): what we allotted and the CRM's leads and customers by origin. A test reads the imports and finds no
  figure of a platform.

## Done when

- the rule off or not cleared: no limit moves, whatever the figures
- a stop at every write: both the row and the limits, or neither; two workers: once in the month
- staff limits stay; floors and locks above the total change nothing; the sum of the limits is never above the total to divide
- a lower limit puts no account over at once, and its budgets follow on the next account day
- two currencies: floors converted up, results converted down
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/split-accounts.test.ts` passes, and so do
  `node autobuild/steps/tadp-checks.mjs list`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `needs`, `attacks --step TADPS11c` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS11c` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Where lead finding's share comes from.

## Review

Review on Fable at high effort, by an agent that did not see the work: independent, required because this code moves limits. Look
at: `split-accounts.ts`, which moves the limits of accounts (Q41.1320). The review report has the line `Reviewed on:` (contract
section 2). A reviewer does not run the full `pnpm verify` (contract section 1).
