STATUS: DONE

# TADPS02c: cases of rule sets; the attacks

Two case files and the test that checks them. No product code changed.

- `cases/rule-sets.json`: 134 cases, R-01 to R-134. 10 are good, 124 are bad.
- `cases/attacks.json`: 92 attacks, A-1 to A-92, over the 20 steps whose checks run `attacks --step`.
- `attack-cases.test.ts`: 34 tests.

## Needs a mend before TADPS08b

`cases.test.ts` (TADPS02a) holds the literal `attackCase('A-0')` to test that an unknown id throws. `tadp-checks.mjs attacks --step` and `--all` take every such literal for an attack that is run, and refuse an id that names no case. So the gate of each step that names the whole test folder will fail: TADPS08b first, then TADPS05c, TADPS11b, TADPS14 and TADPS16a.

- Shown with `node autobuild/steps/tadp-checks.mjs attacks --step TADPS08b`, which lists `attackCase('A-0') names no case`.
- Mend: pass that id as a variable in `cases.test.ts`, as `attack-cases.test.ts` does.
- I may change neither file. It is `TADP-F2` in `autobuild/FINDINGS.md`. It blocks nothing in this step.

## Done when

- **`attack-cases.test.ts`** checks that ids are unique over all JSON files of the folder, exact member names and types, each code of `RuleProblem`, each parameter of Q41.1310 (refused below and above its range, allowed at both ends), each rule set the brief names, and that `attackCase` throws for an unknown id.
- **Tests.** `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/attack-cases.test.ts packages/server/test/advertising/policies/cases.test.ts` gave `Tests 52 passed (52)` and `tadp-checks tests: ok`.
- **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended with `verify: ok`.
- **Track checks.** `scope`, `free`, `frozen` (255 cases compared with 5c89b7c3b) and `attacks --complete` each printed `ok`.
- After these runs I corrected the text of one attack (A-16 named a rule that has no true-or-false figure). The full run below came after that and includes the test files and the three phases.
- **Full run.** `node autobuild/steps/tadp-checks.mjs save TADPS02c`:

Verify: exit 0 in 1599 s (1553 test files)

I also wrote a throwaway version of the check, outside the repository, on the real `parseExpr` and `evaluate`. It gave the expected answer for all 134 rule sets. It shares my reading of the spec, so it proves the cases consistent, not the reading right. The amounts of A-1, A-2, A-3, A-5, A-6, A-7 and A-8 were computed with `pace.ts`.

Rule 14: nothing searched. The step holds cases and a test for this platform's own rules, no generic piece. Nothing was copied and no dependency added.

Provides:
- `cases('rule-sets')`: `{ id, title, why, value, cleared, tenant, key?, expect: { code, path }[] }`. `key` is there exactly when `tenant` is true.
- `cases('attacks')` and `attackCase('A-<n>')`: `{ id, title, given, attempt, expect, step }`.
- For TADPS06a, what the spec left open about `code` and `path`, each with a line in `docs/DECISIONS.md`:
  - Paths are member names joined by `.`; the empty text is the value itself. Problems are sorted by path, in code units.
  - `key` also covers one of the eight keys that is missing.
  - `pair` is one problem at the path of the rule. Parameters and condition are still judged, by the signal and level the rule names.
  - `when` is one problem per rule, at `when`. A missing `when` is `shape`.
  - The own parameters are whole numbers.

For TADPS06a and its reviewer: some conditions pass the check as Q41.1310 describes it and still defeat a rule. An `or` without parts never holds, and `wasteful` compared with a text never holds and does not throw (both tried with `evaluate`). With either, `stop_waste` is on in the set and never pauses anything. No case fixes this either way, so a stricter check stays possible.

Deviations: none from the brief. `cases.ts` already had the types of both files, with `key` for a tenant's rule, so it is unchanged.

Size: 254 lines of test, cases not counted.

Skipped: none.
