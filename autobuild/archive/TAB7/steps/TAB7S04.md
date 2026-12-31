# TAB7S04 · Limits

## Outcome

`limits.ts` answers whether an act may happen under the limits of the code and of the staff. This is the staff's list of what the AI may never do, so every doubt refuses: an unknown act, a missing
fact, a fact of another type. Only one thing is let through on purpose: a staff limit without a value does not stop the version in use.

## Read

- autobuild/steps/TAB7-rules.md: sections 7 and 11 to 13
- packages/experiment-rules/src/contract.ts (from `FactValue` to `limitsComplete`), src/index.ts, test/surface.test.ts, test/cases-run.ts

## Owns

- packages/experiment-rules/src/limits.ts, its three exports in src/index.ts, test/limits.test.ts, the list `VALUES` of test/surface.test.ts; test/disputed.json (rules section 13)

## Do not change

- packages/experiment-rules/test/cases/, test/reference.ts, test/cases-run.ts, test/run-cases.mjs, test/cases.test.ts: the specification from S02b. A case that is
  wrong by the rules file goes into `disputed.json`, as rules section 13 says.
- The other files of `src`.

## Interfaces

    checkFacts(specs, limits, act, facts, missing: 'skip' | { waived: readonly string[] }): LimitAnswer
    missingCodes(specs, values, currencies): string[]
    limitsComplete(specs, values, currencies, confirmed): boolean

- `checkFacts` and `missingCodes` use one shared function for "the key and the value of this staff limit", so they cannot disagree.
- Members of `facts` and `values` are read with `Object.hasOwn`: a fact named `constructor` that is not there is missing.
- Tests beside the cases, with `fast-check` (fixed seed): with `'skip'` and `values` empty, only limits of the code and missing facts refuse; removing a value never turns a refusal of a challenger into `ok`
  unless its key is waived; for an act that at least one spec already names, adding a spec never turns a refusal into `ok`; with a `per: 'currency'` staff spec and no currency the list is never complete; the order of a list never matters; inputs are unchanged.

Rule 14: platform-specific rules; no search needed.

## Done when

- `node packages/experiment-rules/test/run-cases.mjs limits` exits 0
- `pnpm test packages/experiment-rules` passes, with limits.test.ts
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has a line `Wrong cases:` (or "none")

## Out of scope

- The codes of the kinds (TAB3, TAB5, TAB6), saving a list, who may do it. The guard (S05). This step is reviewed with S07.
