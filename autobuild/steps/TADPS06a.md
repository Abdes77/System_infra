# TADPS06a · [free] The rule format, its check and rule set 1
Mark: free. It needs nothing that is missing: `@erp/records/expr`, `@erp/workflow` and `@erp/ads-signals` are in `main`; the lines
that let `packages/server` import `@erp/ads-signals` are this step's.

Requirements: Q41.1301, Q41.1310, Q41.1311. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301 Q41.1310 Q41.1311`

Beside: TADPS05a (disjoint files).

## Outcome

A rule set that is wrong cannot be stored: one pure check names every problem and never throws. Rule set 1 exists as a frozen
constant with its hash.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1310, Q41.1311, Q41.1301
- autobuild/steps/TADP-types.md sections 1, 4 and 5
- packages/server/test/advertising/policies/cases/rule-sets.json and cases.ts
- packages/records/src/expr/{index,schema,check,evaluate}.ts; packages/ads-signals/src/{index,defaults,check}.ts;
  packages/workflow/src/canonical.ts
- .dependency-cruiser.cjs lines 160 to 185; docs/ARCHITECTURE.md lines 40 to 60 and 130 to 140

## Owns

- packages/server/test/advertising/policies/cases.test.ts, one line only: the literal `attackCase('A-0')` becomes a call with the id
  in a variable, because the `attacks` check reads the literal as a case that does not exist (TADP-F2 of autobuild/FINDINGS.md; mark
  it mended there). The assertion stays: an unknown id throws.
- packages/server/src/advertising/policies/format.ts, packages/server/src/advertising/policies/defaults.ts
- packages/server/test/advertising/policies/format.test.ts, packages/server/test/advertising/policies/defaults.test.ts
- one line each: .dependency-cruiser.cjs (`T('ads-signals')` in the list of `packages/server`), packages/server/package.json
  (`"@erp/ads-signals": "workspace:*"`), pnpm-lock.yaml (by `pnpm install`)
- docs/ARCHITECTURE.md: the two places that say who may import `ads-signals`
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — the specification for this step
- packages/ads-signals/**, packages/records/**
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Exports: section 4 of TADP-types.md. `checkRuleSet` and `checkRule` have the signatures of Q41.1310, report **all** problems in
  the order of the path, and answer `set` or `rule` only when there is none.
- The allowed combinations of signal, level and action are the rows of Q41.1311 and nothing else (`pair`); the key fixes the row.
  `stop_waste` with `enabled: false` in a set is `always_on`; `checkRule`, which is for one tenant, does not know the switch.
  `move_between_platforms` enabled, in a set or given to `checkRule`, without `cleared` is `not_cleared`.
- Unknown members of any object are `shape`, unknown parameters `param_unknown`: this is what keeps the pace out of the rules
  (Q41.1301). Own members only (`Object.hasOwn`), so a prototype name is unknown.
- `when`: `parseExpr`, then every `var` must be `vars.<name>` of `varsOf(signal, level)` (Q41.1315 lists them; `campaigns` for
  level `campaign`, `accounts` for level `account`), no `field`, at most 20 nodes counted with every comparison, and one
  `evaluate(when, null, { user: { id: null }, now: '2000-01-01T00:00:00.000Z', vars })` with a sample value of the right type for
  each name must not throw.
- Ranges are the table of Q41.1310, whole numbers where the signal wants them (packages/ads-signals/src/check.ts). `paramsOf`
  fills from `DEFAULTS` and the own values of Q41.1311, and takes the own ones apart, because a signal throws on a member it does
  not know.
- `RULE_SET_1` holds every parameter written out, so that a later change of `DEFAULTS` cannot change a stored set. `hashRuleSet`
  is the SHA-256 (hex) of `canonicalJson` of `@erp/workflow`; `RULE_SET_1_HASH` is a literal, and a test compares. TADPS03a writes
  the same set into a migration.

## Done when

- `cases.test.ts` passes, and holds no literal id that is no case
- every case of `rule-sets.json` passes, and 2,000 broken variants of rule set 1 (a member removed, renamed, of another type)
  never make the check throw
- `RULE_SET_1` passes `checkRuleSet`; every signal accepts `paramsOf(...).signal` of its rules
- no parameter, variable or own value is named after a member of `PACE` (a test compares the names)
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/format.test.ts
  packages/server/test/advertising/policies/defaults.test.ts` passes, and so do `pnpm check:imports`, `pnpm install
  --frozen-lockfile`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen`, `attacks --step TADPS06a` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS06a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- Storing and numbering sets, `rulesFor` (TADPS06b). Deciding anything.

## Review

By an agent that did not see the work, on Opus at high effort. Write ten rule sets that should not pass, first of all one that
makes a raise larger or more frequent, and add those that do. A reviewer does not run the full `pnpm verify` (contract section 1).
