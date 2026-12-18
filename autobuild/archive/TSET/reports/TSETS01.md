STATUS: DONE

# TSETS01: Package @erp/settings-registry, part 1 (field builders, declarations, hash)

## Done when

- `pnpm verify` exits 0. I ran it in the background. The last lines were `Test Files 887 passed | 17 skipped (904)`, `Tests 32436 passed | 30 skipped (32466)`, `verify: ok` and exit 0. The first full run failed once in `packages/server/test/connectors/call.test.ts`, in "takes an exclusive lock on the connection and call tables while the server answers" (timing, 1050 ms, under load). That test has nothing to do with this step. It passed when I ran it alone (22/22), and the full rerun passed.
- `pnpm test packages/settings-registry`: `Test Files 4 passed (4)`, `Tests 105 passed (105)`. What the files cover:
  - `test/fields.test.ts`: the kept ported cases, plus cases for money, duration, time, JSON-only descriptions, `describeField`, `blankValue`, `walkField`, and refusals when a field is declared.
  - `test/hash.test.ts` (node environment): `sha256` of @noble/hashes against `node:crypto` for the source's nine inputs. `hashValue` checked as the first 16 hex digits of the node SHA-256 of `canonicalJson`. `sameValue` gets the source's `jsonEqual` cases.
  - `test/entry.test.ts`: reads the import graph of `src/index.ts` with a regex and follows `@erp/*` through the packages' exports. It reaches only `zod`, `@noble/hashes`, `@erp/money` and `@erp/workflow/canonical`. No `node:` module, and no server, server-admin or db file. It also checks that `exports` is exactly `"."` and that `sideEffects` is false.
  - `test/define.test.ts`: the three patterns, `SETTING_LAYERS` and `MAX_VALUE_BYTES`. Each `defineSetting` refusal: bad or missing module, bad key, label or help that is text, a field that is not a field, a default that fails the schema, a default over `MAX_VALUE_BYTES`, `tenantEditable` without `tenant`, empty, unknown or duplicate scopes. The `defineModule` refusals (bad name, a setting of another module, a duplicate key) and the `createRegistry` refusal (a module listed twice). `find` for `__proto__`, `constructor`, `toString`, `hasOwnProperty` and `prototype` on the module and the registry. A value over `MAX_VALUE_BYTES` is refused as `too_large` before the schema runs (a spied `safeParse` is never called). Also the exact-limit boundary, tidied values and zod codes with paths.
- `pnpm check:imports` → `imports ok: 2230 files, 10771 imports`. `node tools/checks/layout.mjs` → `layout ok: 3 apps, 23 packages`. `pnpm check:licences` → `licences ok: 752 packages`.
- `docs/DECISIONS.md` ends with the sixteen `TSETS01:` lines (`tail -16 | grep -c '^- TSETS01: '` → 16). `THIRD_PARTY.md` has 7 rows, one per ported file and test: fields.ts, define.ts, hash.ts, validate.ts, fields.test.ts, hash.test.ts and entry.test.ts.

## What was built

- `packages/settings-registry/src/`:
  - `names.ts`: the patterns, `SettingDeclarationError` and `assertLabelKey`.
  - `fields.ts`: the builders `f.text`, `f.number`, `f.boolean`, `f.choice`, `f.list`, `f.object`, `f.money`, `f.duration`, `f.time` and `f.nullable`. Each field carries a `schema` and a JSON-only `description`.
  - `define.ts`: `defineSetting`, `defineModule`, `createRegistry` and `SETTING_LAYERS`.
  - `validate.ts`: `validateSetting` and `MAX_VALUE_BYTES`.
  - `hash.ts`: `hashValue` and `sameValue`.
  - `index.ts`.
- `test/fixtures.ts` holds a module `demo` with one setting of each kind, plus a module `alpha` and a registry. TSETS02 reuses it.
- Wiring:
  - `packages/workflow/package.json`: new export `"./canonical"`.
  - `pnpm-workspace.yaml`: `@noble/hashes 2.4.0` in the catalog.
  - `pnpm install`: lock updated.
  - `tools/checks/layout.mjs`: the new folder added.
  - `.dependency-cruiser.cjs`: the folder added. It may import money and only workflow `/canonical`. server and server-admin may import it, and apps/client and apps/admin do so through the existing rules.
  - `docs/ARCHITECTURE.md` section 2: one table line and one bullet.
- Rule 14 search: installed packages only. `zod`, `@noble/hashes` 2.4.0 (MIT, already in node_modules through better-auth) and `@erp/money`'s `isCurrency` covered everything. I did not search the npm registry; nothing was missing.

## Ported cases dropped

- fields.test.ts:
  - Format cases for phone, time, date, zip, us_state, origin and model_id (those formats are dropped; `f.time` has its own cases).
  - The template placeholder cases and the `templates` block (`renderTemplate` and `templateVariablesIn` are dropped).
  - "weekly hours and daily windows" (`weeklyHours` and `dailyWindow` are dropped).
  - The English message assertions became zod issue codes.
  - `stringList` became `f.list(f.text(...), { unique: true })`.
- hash.test.ts: the `canonicalJson` cases for `undefined` at the top level and in an array or object. That function is now @erp/workflow's, which by its own rules throws at the top level. Those cases are covered by its own tests. The key-sorting case is kept as `hashValue` and `sameValue` cases.
- entry.test.ts: the `./server` entry case (the package has no server entry). The `registry/qualification.ts` walk assertion became one on this package's own files.

## Deviations

- `tools/checks/pins.mjs` is not listed under Owns. It needed one line, `'@noble/hashes': '2'`, or `pnpm check` (pins) fails on any new catalog entry. Earlier tracks added their dependencies the same way.
- Exported beyond the contract, because forms and TSETS02 need them: `blankValue`, `walkField`, `TEXT_FORMATS`, and the types `Field`, `FieldDescription`, `FieldProblem`, `ChoiceOption`, `ChoiceDescription`, `Money`, `TextFormat`.
- Builder choices: a number's unit is a catalog key (`unitKey`). Choice options are `{ value, labelKey }`. `f.nullable(field, nullLabelKey)` takes the key as its second argument. A custom rule reports zod code `custom`, with a short token as the issue message, never person-facing text.
- `validateSetting` takes `Pick<SettingDeclaration<T>, 'schema'>`, which a full declaration satisfies. It refuses a value that is not plain JSON, where `canonicalJson` throws, as `invalid_type` before the size check.
- I recorded these choices in one `TSETS01 (builder choices)` line in `docs/DECISIONS.md`. It sits just before the sixteen lines the brief names, so the file still ends with those sixteen.
- The source's `validate.ts` has no size check. Only its single-gate idea was kept; the size-then-schema order is new.

## Skipped

None. No live check applies.

## UI deferred (for autobuild/UI_DEFERRED.md)

None. This step builds no screen. The settings form drawn from `FieldDescription` belongs to a later TSET step.
