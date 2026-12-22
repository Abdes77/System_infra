# TSETS01 review

No changes needed.

The step's own commit is 4d71a13. The rest of the range a17b04e..4d71a13 is the merge of main (TVSP), so this review covers only the files that commit changed. No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`: empty diff).

## What I checked

- **Contract against `src/index.ts`.** The three patterns match the brief exactly, and so do `MAX_VALUE_BYTES`, `SETTING_LAYERS`, `StoredLayer`, `f` (all ten builders), `describeField`, `SettingSpec`, `SettingDeclaration`, `SettingDeclarationError`, `defineSetting`, `defineModule`, `createRegistry`, `SettingProblem`, `SettingCheck`, `validateSetting`, `hashValue` and `sameValue`. The extra exports (`blankValue`, `walkField`, `TEXT_FORMATS`, a few types) are listed under the report's deviations and recorded in DECISIONS.
- **defineSetting.** It refuses: a bad or missing module, a bad key, a label or help key that is not a catalog key, a field that is not a field, a default that fails the schema or is over `MAX_VALUE_BYTES`, `tenantEditable` without `tenant`, and scopes that are empty, unknown or listed twice. The default is the value after the schema tidies it, deep-frozen. zod returns new objects and arrays, so the caller's own value is never frozen.
- **find and object internals.** `defineModule` and `createRegistry` look settings up in `Map`s, so `__proto__`, `constructor`, `toString` and the like find nothing. The tests prove this for both.
- **validateSetting.** It measures the UTF-8 bytes of `canonicalJson` before the schema runs. A spied `safeParse` proves the schema is never called for a value over the limit, and the exact-limit boundary is tested. A value that is not plain JSON (a cycle, `undefined`, a Date, NaN, deep recursion) is caught as `invalid_type` rather than thrown. Values reach it from parsed JSON, so a sparse array cannot inflate the work before the size check.
- **Builders, probed in a temporary test (since removed).**
  - Money refuses 2^53 (zod 4's `int()` accepts safe integers only), a lower-case code and an unknown code.
  - A multiple choice refuses unknown values and sorts the chosen ones into option order.
  - A nested object check is not called when a property has the wrong type, so a check cannot crash on a missing property.
- **Hash.** `hashValue` is checked against `node:crypto` over `canonicalJson`. `@noble/hashes` 2.4.0 is MIT, is in the catalog and lock, and is pinned in `pins.mjs`. That file is outside Owns, but the edit is a one-line addition the pin check needs, and the report says so.
- **Browser safety.** `entry.test.ts` walks the import graph with a regex, not the TypeScript compiler API, and follows `@erp/*` through each package's exports. Only `zod`, `@noble/hashes`, `@erp/money` and `@erp/workflow/canonical` are reached. `.dependency-cruiser.cjs` limits the package to `money` and the `workflow/canonical` subpath, lets `server` and `server-admin` import it, and the generated `apps/client` and `apps/admin` rules allow it too.
- **Test environment.** `settings-registry` is not in `nodePackages`. Its tests run in the happy-dom project, and only `hash.test.ts` and `entry.test.ts` switch to node with `// @vitest-environment node`, so `fields.test.ts` and `define.test.ts` also prove the code runs in a browser-like environment. This is acceptable: the brief makes `nodePackages` conditional.
- **Ported cases.** I compared the tests with the source's `fields.test.ts`, `hash.test.ts` and `entry.test.ts` at 5e75fe3. Every case that still applies is kept. The dropped cases (formats, templates, weekly hours, the server entry, canonicalJson's own `undefined` cases) are listed in the step report.
- **Typecheck.** An ad hoc `tsc` over `src` plus `test` fails only on Node types in the two node test files. The fixtures that TSETS02 reuses typecheck.
- **Records.** `docs/DECISIONS.md` ends with the sixteen `TSETS01:` lines. `THIRD_PARTY.md` has 7 rows, one per ported file and test, with the source URL, branch, commit and "owner's own code". Nothing is copied from n8n or the SPEC §4 projects. No duplicate exists elsewhere in the repository: nothing else declares settings or hashes with sha256.

## Minor, not changed

- The doc comment of `ObjectOptions.check` says the check "runs only on a value that is otherwise valid". zod 4 still runs it when the only other problem is an unknown property (`unrecognized_keys`). The properties are already type-checked by then, so this is harmless.
- A number's `step` option and the booleans `tenantEditable` and `sensitive` are checked only by their TypeScript types, not when the module loads.

## Commands run

- `pnpm test packages/settings-registry`: 4 files, 105 tests passed.
- `pnpm check:imports` printed `imports ok: 2238 files, 10824 imports`.
- `node tools/checks/layout.mjs` printed `layout ok: 3 apps, 23 packages`.
- `pnpm check:licences` printed `licences ok: 770 packages`.
- `pnpm verify` ended with `verify: ok in 819.6 s`, exit 0.
