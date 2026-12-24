STATUS: DONE

# TADPS06a: the rule format, its check and rule set 1

Verify: exit 0 in 1353 s (1558 test files)

The record `autobuild/reports/TADPS06a.verify.json` is of the code as it stands: after a pause the hash of every file in it was compared with the working tree, all equal.

## Done when

1. `cases.test.ts` passes and holds no literal id that is no case. `node autobuild/steps/tadp-checks.mjs tests format.test.ts defaults.test.ts cases.test.ts` (full paths under `packages/server/test/advertising/policies/`): "Tests 179 passed (179)", `tadp-checks tests: ok`. The literal `attackCase('A-0')` is now passed as a variable; TADP-F2 is marked mended in `autobuild/FINDINGS.md`.
2. Every case of `rule-sets.json` passes, and 2,000 broken variants never make the check throw: `format.test.ts`, "the cases of rule-sets.json" and "2,000 broken variants of rule set 1 never make it throw".
3. `RULE_SET_1` passes `checkRuleSet` and every signal accepts `paramsOf(...).signal`: `defaults.test.ts`, "passes the check without a confirmation..." and "gives every signal parameters it accepts".
4. No parameter, variable or own value is named after a member of `PACE`: `defaults.test.ts`, "names no parameter, variable or own value after a member of PACE".
5. `node autobuild/steps/tadp-checks.mjs tests .../format.test.ts .../defaults.test.ts`: "Tests 161 passed (161)", `tadp-checks tests: ok`. `pnpm check:imports`: "imports ok: 3671 files, 17782 imports". `pnpm install --frozen-lockfile`: "Done", exit 0.
6. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each "verify: ok", exit 0 (typecheck and lint run on the final code; `check` ran before the last change to `nodesOf` in `format.ts`, and the full run after it includes it). `tadp-checks.mjs scope`, `free`, `frozen` ("495 cases compared with cde2eceef"), `attacks --step TADPS06a` ("attack cases: 98, asked for 6"): each `ok`.
7. `node autobuild/steps/tadp-checks.mjs save TADPS06a`: "Verify: exit 0 in 1353 s (1558 test files)".

Attack cases run in `format.test.ts`: A-10, A-11, A-12, A-13, A-14, A-15.

Rule 14: no search. The step is platform-specific (our rule format and its allowed values). It reuses `parseExpr` and `evaluate` of `@erp/records/expr`, `canonicalJson` of `@erp/workflow`, `DEFAULTS` and the signals of `@erp/ads-signals`, `node:crypto`, and the seeded generator of the `ads-signals` tests. No new package from the registry, no copied file.

## Provides:

`packages/server/src/advertising/policies/format.ts`
- `checkRuleSet(value: unknown, input: { cleared: boolean }): { set: RuleSet | null; problems: RuleProblem[] }`
- `checkRule(key: PolicyKey, value: unknown, input: { cleared: boolean }): { rule: PolicyRule | null; problems: RuleProblem[] }`
- `paramsOf(rule: PolicyRule): { signal: Record<string, number>; own: Record<string, number> }` (complete)
- `varsOf(signal, level): Record<string, 'text' | 'number' | 'boolean'>`
- `hashRuleSet(set: RuleSet): string` (SHA-256 hex of the canonical JSON)
- everything of `./types.ts` (`export *`, `POLICY_KEYS` included)

`packages/server/src/advertising/policies/defaults.ts`
- `RULE_SET_1: RuleSet` (frozen at every depth)
- `RULE_SET_1_HASH = '80991875a7883a0b97c8929a4e263f03b2ac2156908dd0ba2ba3e525cb6d5328'`

`packages/server` may now import `@erp/ads-signals`.

Deviations:
- The check answers a new object made of the checked members, not the value that came in; a condition whose parsed form differs from the given one in canonical JSON is `when` (`docs/DECISIONS.md`, four TADPS06a lines, which also cover the fail-closed cases and `paramsOf` with an unknown name).
- Two `biome-ignore lint/suspicious/noThenProperty` comments, in `format.ts` and `defaults.ts`: `then` is the member name of Q41.1310. `packages/workflow/src/steps/condition.ts` does the same.
- A condition that compares a text name with a number literal (for example `ne` of `vars.state` and 5) is accepted: `evaluate` does not throw on it, and Q41.1310 refuses only unknown names and conditions that throw. It is always true or always false. It changes no amount, since amounts come from the signals, but a reviewer may want the rule tightened.

Size: about 900 lines with tests, cases not counted (`format.ts` 395, `defaults.ts` 105, `format.test.ts` 304, `defaults.test.ts` 90), against an aim of 770.

Skipped: none.
