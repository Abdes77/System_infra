STATUS: DONE

# TIP8S03: Manifest and sample modules

Built: `packages/config/src/module-file.ts` (`parseModule`, `parseBaseManifest`, `adminsRoleFaults`, `MODULE_FAULT_CODES` with 20 codes), its lines in `packages/config/src/index.ts`, the samples `packages/config/fixtures/modules/{alpha,beta}`, `packages/config/test/layers/{module-file.test.ts,support.ts}`, seven lines in `docs/DECISIONS.md` (end of the TIP8 section).

Verify: exit 0
Verify time: 3440 s

## Done when

1. `module-file.test.ts` passes with the counts: the gate's command (`pnpm exec vitest run packages/config/test/layers/` with its label count) printed `65 tests passed, every label counted` (`sound:` 4, `refused:` 26, `every code has a case` 1, `portal:` 12, `admins rule:` 4, `admins:` 5, `word:` 7, `never throws:` 1).
2. Both samples parse without a fault (tests `sound: alpha …`, `sound: beta …`). `stackIssues` of each alone is named by the test `each sample alone names only missing references that its when or requires explains`: alpha has `missing_ref` at the page `alpha_units` (its button under `when: ["beta"]` creates a record of beta's type) and at the role `alpha_clerk` (its rule for beta's type, which composing leaves out without beta); beta has one issue at `beta_reference`, which points at alpha's type (`requires: { alpha: 1 }`), under the code `invalid_target` (see Deviations). Both together have no issue.
3. `MODULE_KEYS` already holds `agreements` (48), `campaigns` (85) and `market` (87): checked in `packages/industry-packs/src/lists.ts`, no line added.
4. `pnpm verify`, one whole run started detached: `.tmp/tip8s03-verify.log` ends `verify: ok in 3440.4 s`, `TIP8S03 verify exit 0` (3,508 test files passed, 41 skipped; 154,147 tests passed). Before it, `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side: 0, 0, 0.

Also checked by hand, not by the verify: `tsc` over `src` and `test/layers` of `packages/config` without an error.

Rule 14: nothing generic, no search. Reused: `parseConfigDoc` and its schemas, `wordsIn`, `PACK_LIMITS.wordForm`, `PORTAL_RECORD_VARIABLE`, `FEATURE_KEYS`, `TENANT_TABLES`, `newId`, `samplePack`, `sampleModules`, `packObjects`.

Deviations:
- A reference field whose target type is not there is reported by `stackIssues` as `invalid_target`, not `missing_ref`. So "names only missing references" holds for beta in substance, under that code.
- `too_long` is also judged on language maps inside page settings that hold a word. A plain string in settings has no limit.
- A `$t(words:` in `module.json`, its name included, is `word_out_of_place` (composing reads the document only).
- `parseBaseManifest` also judges the words of the base's document, since its answer carries `words`. It does not check module keys (it has no list).
- `adminsRoleFaults` lets `grants: {}` pass (an effective role always has the member) and refuses a value that is no object.
- `beta` has an admins' role besides the portal role the brief asks for.
- Design 10.3 and the contract comment on `ModuleFile.when` allow `<role id>:<type id>` in a module; the brief says base only, and the brief is followed.

Skipped: none.

For the chain session:
- TIP8-F03-1: `ModuleFile.when` in `packages/config/src/contract.ts` and `docs/contracts/configuration.md` 3.7 name the `<role id>:<type id>` key without saying it is for a base only; `parseModule` refuses it in a module (`missing_ref`). The brief of TIP8S04 should not expect it in a module's manifest, or the rule should be changed in one place.
