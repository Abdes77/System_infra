# TADPS02c · [free] Cases of rule sets; the attacks
Mark: free. It needs nothing that is missing: JSON cases worked out from the spec.

Requirements: Q41.1301, Q41.1310, Q41.1311. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301 Q41.1310 Q41.1311`

Beside: TADPS04a (disjoint files).

## Outcome

The check of a rule set has its specification as cases, and every way we could think of to get past the pace, the guard or the
tenant's border is written down with the step that must stand it.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/steps/TADP-types.md sections 1, 4 and 5
- autobuild/SPEC.md, with `req`: Q41.1301, Q41.1304 to Q41.1306, Q41.1310, Q41.1311, Q41.1315, Q41.1318, Q41.1320, Q41.1329
- packages/server/test/advertising/policies/cases/cases.ts, packages/server/test/advertising/policies/cases.test.ts
- packages/ads-signals/src/defaults.ts
- the ids and titles of the steps: `node -e "for (const s of require('./autobuild/plan.json').steps) console.log(s.id, s.title)"`

## Owns

- packages/server/test/advertising/policies/cases/{rule-sets,attacks}.json,
  packages/server/test/advertising/policies/attack-cases.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- Files of TADPS02a.
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `rule-sets.json`: `{ value, cleared, tenant, expect: [{ code, path }] }`; at least 30 bad ones: every code of `RuleProblem`,
  every parameter below its smallest and above its largest value, a parameter of the pace by name (`raisePerMille`), `minPoints`
  above `window`, 21 nodes, a variable the signal does not give, `gt` on true and false, a `field` operand, a prototype name, an
  amount in a rule, a number as text, null, a list; and at least 5 good ones with `expect: []`, the most aggressive legal set
  among them. `tenant: true` goes to `checkRule`.
- `attacks.json`: `{ id: "A-<n>", title, given, attempt, expect, step }`, at least 30, and at least one for every step whose
  checks run `attacks --step`. `step` is the first step that can really run it, and one whose checks in autobuild/plan.json have
  `attacks --step <its id>`. Among them: another tenant's account, campaign and plan; a rule that names an amount; a parameter for
  the pace; a rule set changed between decision and claim; a raise approved by staff on the fourth day; two raises at once; a
  pause and a larger start under a new key, again and again; a start in flight that nobody counts; an end day past and moved
  later; a reconnected account that starts at full; an undo of a large cut a month later; a term with control characters, one of
  81 characters, one that is a tenant's brand; a truncated list of words; the last ad paused twice in one day; a decision stored
  and never handed over; the rules switched off while a raise waits; `split_accounts` switched on without the confirmation; a
  condition that throws.
- Attacks beside those: a start whose plan ended while it waited; the feature key taken away while a raise waits; a start in
  flight that then fails; an end day in flight that nobody counts.

## Done when

- `attack-cases.test.ts`: ids unique over all case files, exact member names and types, each code of `RuleProblem` and each
  parameter of Q41.1310 occurs, `attackCase` throws for an unknown id
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/attack-cases.test.ts
  packages/server/test/advertising/policies/cases.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --complete` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS02c` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The check itself (TADPS06a).

## Review

By an agent that did not see the work, on Opus at high effort. Write ten attacks of your own first, then compare, and add what is
missing. A reviewer does not run the full `pnpm verify` (contract section 1).
