# TIP1S01 · Types, package, exports

## Outcome

`packages/industry-packs` exists as a complete package, listed everywhere a package is listed and proven pure by a test, with every type of the pack format, the closed lists, the limits, the
issue codes and one invented good pack for tests. Later steps add files and never touch the set-up again. (Q48.101)

## Read

- autobuild/SPEC.md: "Where the track starts", Q48.101 and the appendix (the sample pack)
- packages/country-packs: package.json, src/index.ts, test/imports.test.ts (the model of the import test); packages/knowledge/tsconfig.json
- tools/checks/layout.mjs (`expected.packages`); .dependency-cruiser.cjs lines 1 to 110 and the `@erp/script-sdk` loop near line 280
- docs/DECISIONS.md: only its last 10 lines

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from '@erp/` may
stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`: `constructor`,
`toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide margin. No text,
name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/: package.json, tsconfig.json, src/index.ts, src/types.ts, src/lists.ts, src/icons.ts, src/condition.ts, src/testing.ts, test/imports.test.ts, test/lists.test.ts,
  test/condition.test.ts, test/sample.test.ts
- added lines only in tools/checks/layout.mjs and .dependency-cruiser.cjs; pnpm-lock.yaml through `pnpm install`; docs/DECISIONS.md (the new last section)

## Do not change

- Any other package, app, tool or root file. pnpm-workspace.yaml needs nothing (`zod` and `fast-check` are in its catalog; `packages/*` is included).

## Interfaces

**package.json** like country-packs: private, `"type": "module"`, `"sideEffects": false`, exports `"."` → `./src/index.ts` and `"./testing"` → `./src/testing.ts`, script `typecheck` = `tsc
--noEmit`, dependency `zod` and dev dependencies `@types/node`, `fast-check`, `typescript`, `vitest`, all `catalog:`. **tsconfig.json** as packages/knowledge (`"types": ["node"]`, include
`src` and `test`). **.dependency-cruiser.cjs**: the folder in `folders` (alphabetical), `'packages/industry-packs': []` in `allowed`, and a `continue` for it with a one-line comment in the
script-sdk loop, beside `packages/stock` (it imports nothing of the workspace). No other package gets it in its list; tracks TIP8 and TIP11 do that. `imports.test.ts` (`//
@vitest-environment node`) reads every file of `src`: allowed are relative paths inside `src`, `zod`, `../packs/index.ts` only from `src/packs.ts` (step TIP1S08 makes both), and `.json`
files under `../fixtures/` only from `src/testing.ts`; a second case shows that it refuses `node:fs`, `@erp/config` and a path that leaves the package.

**src/types.ts** (everything `readonly` but `PackObject` and `PackFieldBody`; written out in full, with one comment per member that is not plain):

```ts
export type LanguageMap = Readonly<Record<string, string>>;           // 'en' and 'sv' are required in names
export interface WordForms { one: string; many: string; a: string; the: string; theMany: string }   // "car", "cars", "a car", "the car", "the cars"
export type FormName = keyof WordForms;  export type CapName = `${FormName}Cap`;                       // "oneCap": the same with a capital, made by code
export type WordView = Record<FormName | CapName, string>;  export type Words = Record<string, WordView>;   // word key -> every form
export interface PackIssue { path: string; code: PackIssueCode; detail?: string }   // path '' is the pack itself; 'unit.classes[0].icon'; detail: the code of another package's check, only there
export interface PackRefs { classes: string[]; fields: { key: string; on: string; type: string }[]; identifiers: string[]; languages: string[] }
export interface Section<T = unknown> { key: string; module: string; schema: (refs: PackRefs) => z.ZodType<T>; neutral: T }
export interface ModuleRef { key: string; types: Record<string, string>; extensible: Record<string, { class: string | null }>; roles: string[] }
export interface PackObject { id: string; kind: 'field'; key: string; rev: number; body: PackFieldBody }
export interface PackFieldBody { typeId: string; type: PackFieldType; name: LanguageMap; order: number; indexed?: boolean;
  options?: { id: string; label: LanguageMap }[]; showWhen?: { formula: string } }
```

`ModuleRef`: `types` is type id → neutral type key; `extensible` is type key → the **key** of that type's field that holds a unit's class, or null (the object form of design 10.3; the list
form in TIP2's spec does not hold); `roles` are role keys without the module. `PackObject` has the shape of `ConfigObject` of `@erp/config`, which this package may not import; its members
and arrays are **mutable in the type**, because a `readonly` array cannot be given where `ConfigObject[]` is asked for (TIP1S07 has a typed line that proves it).

`IndustryPack` and its parts, member by member: `format: 1`; `key`; `prefix`; `name`, `description` (LanguageMap); `words: Record<word, Record<language, Partial<WordForms>>>`; `ai: { about:
LanguageMap; avoid: Record<language, string[]> }`; `playbook: string | null`; `modules: string[]`; `roleSets: { key; name; roles: string[] }[]` (a role is `<module or crm>.<role key>`);
`unit: PackUnit | null`; `fields: PackField[]`; `sections: Record<string, unknown>`. `PackUnit`: `identifiers: { key; name; pattern: string; check?: CheckName | null; scan: boolean;
retired?: boolean }[]`; `classes: { key; name; namePlural; icon; measure: 'distance'|'hours'|'count'|null; measureUnit: string|null; identifiers: string[]; main: string|null; fields:
string[]; required: string[]; publicFields: string[]; storable: boolean; retired?: boolean }[]`; `states: { words: Partial<Record<UnitStateKey, LanguageMap>>; hidden: UnitStateKey[];
forbidden: [UnitStateKey, UnitStateKey][] }`; `equipment: { key; name; group: string; important: boolean; retired?: boolean }[]`. `PackField`: `id` (UUID), `on` (type key), `key`, `type:
PackFieldType`, `name`, `order: number`, `group: string|null`, `options?: { id; label; retired?: boolean }[]`, `unitOf: LanguageMap|null` (the unit of measure shown beside a number, for
example "kW"), `indexed?: boolean`, `retired?: boolean`. The sample of the spec shows `retired` only on a field; design D14 ("nothing a pack ever published is taken away, only retired")
needs it on the others too.

**src/lists.ts** (frozen, `as const`): `MODULE_RANKS` unit 10, buying 20, preparation 30, pictures 35, listings 38, work 40, billing 45, sales 50, sale_money 55, rental 60, storage 70,
showroom 80, figures 90, suppliers 95, one line each, and `MODULE_KEYS` (its keys, by rank); `PURPOSES` register, data, risk, trade_system, technical_data, market_value, lender, cover,
maker; `CHECK_NAMES` iso3779, iso10087 (names only; the arithmetic belongs to `@erp/units`, track TIP9); `UNIT_STATES` expected, received, in_preparation, ready, for_sale, reserved, sold,
delivered, archived; `FIXED_STATES` (never hidden) expected, received, sold, archived; `PACK_FIELD_TYPES` text, longText, number, money, date, boolean, choice, multiChoice, url;
`PUBLIC_UNIT_COLUMNS` (columns of a unit every class may show in public) title, maker, model, variant, model_year, first_use_on, colour, pictures, asked_price, usage_amount; `UNIT_FIELDS`,
the neutral fields of a unit as `{ key, type }` (design 3.2, without those that tell a cost or a holder), so that a section can name them: title text, class choice, identifier text, branch
orgUnit, legal_entity legalEntity, maker, model, variant text, model_year number, first_use_on, expected_on date, colour text, pictures attachment, asked_price money, asked_price_changed_on
date, state choice, state_since dateTime, holding choice, acquired_on, disposed_on date, days_held number, in_stock_since, for_sale_since date, sale_price money, sold_on date,
sold_internally boolean, received_on date, equipment_count, usage_amount number, usage_at date, usage_measure choice, on_hold boolean; `PACK_LIMITS` { bytes: 1_048_576, nodes: 250_000,
firstIssues: 100, nesting: 64, classes: 200, fields: 400, fieldsPerClass: 60, equipment: 2000, wordForm: 40, pattern: 100, about: 600, avoid: 20, indexedPerType: 10, formula: 4000 };
`PACK_ISSUE_CODES`, one line each with a comment that says when: `not_plain_data, too_large, unknown_member, missing_member, format, missing_language, word_too_long, placeholder_in_word,
unknown_word, unknown_section, unknown_module, unknown_icon, unknown_check, key_prefix, duplicate, not_defined, field_type, not_public, state_not_hideable, pattern, address_not_allowed,
unknown_role, unknown_type, not_extensible, removed_field, removed_class, removed_identifier, removed_equipment, removed_option, type_changed, key_changed`. The union types come from the
lists. A later change only adds.

**src/icons.ts**: `ICON_NAMES` car, van, motorcycle, camper, boat, sailboat, engine, trailer, machine, bicycle, box, building, tool, key, tag, circle, and nothing else in the file: it is the
one file of `src` that the check of step TIP1S12 does not read.

**src/condition.ts** (used by the check and by the objects, not exported from `index.ts`): `classCondition(classField, classKeys)` answers `IN(<classField>, "a", "b")` in the given order,
the formula by which a field is shown only for its classes; `conditionTooLong(classKeys)` is true when that text with a field name of 40 characters passes `PACK_LIMITS.formula`. Both keys
are only ever `^[a-z][a-z0-9_]{0,39}$`; anything else throws a `TypeError`, so no text of a pack can become formula. `condition.test.ts` parses the text with `parseFormula` of
`../../formula/src/parse/index.ts` (relative path, in the test only) for 1, 2 and 100 keys.

**src/testing.ts** (`@erp/industry-packs/testing`, never imported by `index.ts`): `samplePack(): IndustryPack`, a fresh deep copy each call of an invented good pack in neutral words (key
`sample`, prefix `sam`, an industry that lends machines): every member of the format used at least once, two classes with different measures, one of them storable, three fields on `unit`
(one listed by both classes, one by one, one by none) and one on `work_order`, a choice with three options, two identifiers of which one has a `check`, two pieces of equipment, one hidden
and one renamed state, one forbidden move, one role set, `sections: { suppliers: { register: [] } }`, texts in `en` and `sv`; fixed UUIDs made once with `node -e
"import('./packages/db/src/id.ts').then(m=>console.log(m.newId()))"`. And `sampleModules(): ModuleRef[]` for `unit` (type `unit`, class field `class`) and `work` (type `work_order`,
extensible with `class: null`) with the roles the role set names. `sample.test.ts` checks by hand-written assertions what this paragraph promises.

`src/index.ts` exports all of types, lists and icons by name, under a header comment that says what the package is, that it is pure, and why it is erasable TypeScript.

The new section of docs/DECISIONS.md is `## Final build, track TIP1` at the very end of the file, with a line for each settled point above (`ModuleRef.extensible`, `retired` on every part,
`unitOf`, `PUBLIC_UNIT_COLUMNS`, `UNIT_FIELDS`, `PackIssue.detail`, the added codes `removed_equipment` and `removed_option`, `PackObject` instead of `ConfigObject`).

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S01').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 30 minutes and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the background: `mkdir
  -p .tmp && rm -f .tmp/tip1s01-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S01 verify exit $?"' > .tmp/tip1s01-verify.log 2>&1 &`, then wait with calls under ten minutes, repeated
  until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s01-verify.log | grep -q "^TIP1S01 verify exit "; do sleep 10; done'`. Change nothing meanwhile. Only when it is
  `TIP1S01 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. In every case the test's name, its error and both results stand under `For the chain session:` in
  the report as a finding with an id `TIP1-F01-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a loosened test or
  check.
- Under `autobuild/` write only `autobuild/reports/TIP1S01.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S01:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `pnpm install --frozen-lockfile` passes, and a browser bundle of `src/index.ts` builds and esbuild prints nothing
- the four test files pass, nothing skipped, with titles starting `imports:` (3), `lists:` (4), `condition:` (4) and `sample:` (6)
- `node -e "import('./packages/industry-packs/src/index.ts')"` loads in plain Node
- `git diff` of layout.mjs and .dependency-cruiser.cjs shows added lines only
- docs/DECISIONS.md ends with the new section
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- Words, sections, patterns, the check, objects, registry, packs (steps 2 to 10); letting another package import this one.
