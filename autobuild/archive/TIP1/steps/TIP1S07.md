# TIP1S07 · Objects of a pack

## Outcome

A pack's fields become ordinary configuration objects that the platform's own format accepts, always the same ones for the same pack. (Q48.106)

## Read

- packages/industry-packs/src/types.ts (`ModuleRef`, `PackObject`, `PackFieldBody`), src/condition.ts, src/testing.ts (TIP1S01)
- packages/config/src/format/schema.ts: `fieldBodySchema` (line 152) and `entryHeadSchema` (line 468); docs/contracts/configuration.md 1.2, 2.3 and 6.6
- autobuild/SPEC.md: Q48.106 and the point `packObjects` of the appendix

**What every step of this track must know.** `packages/industry-packs` (`@erp/industry-packs`) holds industry packs: data that gives a company its industry's words, classes and fields.
Nothing uses it yet. It is **pure**: no Node built-in, no input or output, no clock, no randomness; it may import `zod` and nothing else (not even another package of the workspace). Its
source loads in plain `node` (type stripping): no `enum`, no `namespace`, no parameter properties, no decorators; relative imports name the `.ts` file; JSON is imported with `with { type:
'json' }`; no `export *` in an `index.ts`. **Neutral words**: an industry's word (car, boat, tyre, workshop, dealer, bil, båt …) only in `packages/industry-packs/packs/` and
`packages/industry-packs/fixtures/`; in `src/` and in names of files, keys and types never. The check `no-crm-code` also refuses `deal`, `contact`, `company`, `companies` in `src/` as
identifier or in a string. **Two greps of the gate** over `packages/industry-packs/src`, comments included: none of `RegExp(`, `new RegExp`, `eval(`, `new Function`, `from 'node:`, `from
'@erp/` may stand anywhere in it (a regular expression is a literal of our own code). Every lookup by a key that a pack or a text brings goes through `Object.hasOwn` or a `Map`:
`constructor`, `toString` and `__proto__` are unknown keys like any other. No unit test asserts a time on the clock; where work must stay linear, count it or compare n with 4n with a wide
margin. No text, name or list is copied from a product. Money is in minor units with a currency. No tax rate is typed or guessed.

## Owns

- packages/industry-packs/src/objects.ts, test/objects.test.ts; one export line in src/index.ts; DECISIONS lines

## Do not change

- packages/config (its tests and contract are read, never touched); any file outside the package.

## Interfaces

```ts
packObjects(pack: IndustryPack, modules: readonly ModuleRef[]): PackObject[]     // a pack checkPack accepts; frozen; in the order of pack.fields
publicUnitFields(pack: IndustryPack, classKey: string): string[]
```

`packObjects` makes one object per field: `{ id: field.id, kind: 'field', key: field.key, rev: 1, body }`, `body` with exactly these members and no other:

- `typeId`: the type id whose key in a given module's `types` is `field.on`. The field **is left out** when no given module has that type, or has it and does not name it in `extensible`: a
  company without that module has no such type.
- `type`, `name` (a copy of the language map), `order`: as given.
- `options`: only for `choice` and `multiChoice`, `{ id, label }` each, retired ones too (records hold them); `retired` is not written.
- `indexed: true`: where the pack says so, for at most 10 fields of a type (`PACK_LIMITS.indexedPerType`): of the fields with the same `on` that say `indexed: true`, retired ones included, the first 10 by
  `order`, then id; else the member is absent.
- `showWhen: { formula: classCondition(<class field>, <class keys>) }`: only when `extensible` names a field for the class **and** at least one class lists the field; the keys of all classes
  that list it, retired ones included (a unit of a retired class still shows its values), in the order of the pack. A field no class lists has none and is shown with every unit.
- **Never** `required` (the unit's own check judges it at the move to `ready` and `for_sale`, so that an import with gaps is possible), `column`, `unique`, `computed`, `defaultValue`,
  `targetTypeId`, `tags`.
- `group`, `unitOf`, `retired` and `scan` have no place in the platform's field body (it refuses unknown members): they stay in the pack, where TIP11 and TIP12 read them. "Not one member the
  pack did not give" means this: nothing invented, and what does not fit is left out.
- `rev` is always 1: the function knows no earlier version. Who publishes a layer raises it for a changed object (contract 6.6); say so in the function's comment and in the report under `For
  TIP8:`.
- Two modules that both have a type of that key: the first given one counts, also when it does not name the type in `extensible` and the second does (the field is left out, as `judgeModules` has
  it). The order of `modules` changes nothing else.

The answer is `PackObject[]` (frozen at runtime to the bottom, mutable in its type, nothing shared with the pack), built like `ConfigObject` of `@erp/config`: this package may not import it (TIP8 lets `@erp/config` import this
package, and that would be a circle, also as a dev dependency). **The test** imports by relative path `../../config/src/index.ts`, as `packages/api-contract/test/body-members.test.ts` does
with its schema.

`publicUnitFields`: a frozen list of its own, the class's `publicFields` as they stand, without the pack's fields that are retired; `[]` for an unknown class and for `unit: null`. Retired classes answer too.

Both are pure, and total for a pack that `checkPack` accepts and modules whose `class` is null or a key (`^[a-z][a-z0-9_]{0,39}$`); another `class` is a fault in our own manifest, and the
`TypeError` of `classCondition` stays. **The platform takes at most 100 formulas on one record type** (`too_many_formulas` of `stackIssues`; `FORMULA_COUNT_LIMITS` in
packages/records/src/formula/plans.ts), the type's own included: `packObjects` does not count them and leaves none out. They change nothing given to them. Nothing generic is built; no search.

**Tests** (`objects.test.ts`): `samplePack()` with `sampleModules()` compared literally with a written-out answer; without the module `work` its field is gone; without `extensible`; a field
of two classes, of one, of none; a type without a class field; 12 indexed fields give 10; one indexed field that stands 11th by `order` keeps it; retired field, class and option; the same input gives deeply equal output and an unchanged input;
the other order of modules. **Opens with `parseConfigDoc`**: `{ schemaVersion: CONFIG_SCHEMA_VERSION, objects }` together with the smallest record types that the document rules ask for is
accepted, and the types and formulas also pass whatever `@erp/config` checks of a stack of layers (`stackIssues`, with two small layers); 100 fields that classes list (two classes at least, one takes 60) pass `stackIssues`, 101 give `too_many_formulas`. `showWhen` of 1, 2 and 100
classes parses with `parseFormula` of `../../formula/src/parse/index.ts` and names only the class field. **A typed line proves that it fits**: `const objects: ConfigObject[] =
packObjects(pack, modules)` with the type from `../../config/src/index.ts`, without a cast; `pnpm typecheck` reads the test. Random packs (fast-check: any subset of the sample's fields,
classes and lists between them): every object parses, no member outside the list above.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- Print this step's own checks and repair until they pass; those that read your report or the log come last: `node -e "for(const c of
  require('./autobuild/plan.json').steps.find(s=>s.id==='TIP1S07').checks)console.log(c.cmd||c)"`
- **Full verify, last.** It takes 20 to 60 minutes in this container and the gate does not run it for this step; it reads your report line and the last line of this step's own log. In the
  background: `mkdir -p .tmp && rm -f .tmp/tip1s07-verify.log && nohup sh -c 'pnpm verify; echo "TIP1S07 verify exit $?"' > .tmp/tip1s07-verify.log 2>&1 &`, then wait with calls under ten
  minutes, repeated until the last line is there: `timeout 540 sh -c 'until tail -n 1 .tmp/tip1s07-verify.log | grep -q "^TIP1S07 verify exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when it is `TIP1S07 verify exit 0`, write `Verify: exit 0` on a line of its own in the report, and `Verify time: <seconds> s`. Never write that log by hand.
- **When it fails.** A failing test of this track: repair the code, then run it again. A failing test elsewhere: run its file alone. If it passes alone, **one second full run at most, never
  until green**; if it fails alone, or the second run fails too, report `STATUS: BLOCKED`. **No known cause excuses a red**: `main`, merged before TIP1S05, has repaired the clock of
  `packages/db/test/id/id.test.ts`, so a red in a test that compares ids is a finding like any other. In every case the test's name, its error and both results stand under `For the chain
  session:` in the report as a finding with an id `TIP1-F07-1`, `-2` … (a test that fails now and then is a finding for the keeper). Never a skip, a retry, a raised limit or timeout, a
  loosened test or check.
- Under `autobuild/` write only `autobuild/reports/TIP1S07.md`. A line `Rule 14:` in it says what was searched and used (or "nothing generic, no search").
- Decisions go into `docs/DECISIONS.md` under `## Final build, track TIP1` at the end of that section, one line each, starting `- TIP1S07:`; also every choice no brief settles.
- Test titles named here are the text of the `it`, not of its `describe`; counts are minimums. `await fc.assert(...)` (the lint refuses it without `await`).
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's checks.

## Done when

- `objects.test.ts` passes, nothing skipped, titles starting `objects:` (12), `opens:` (3), `public:` (5), `random objects:` (1)
- `src/index.ts` exports both functions; the browser bundle builds and holds nothing of `@erp/config`
- the report has the line `For TIP8:`: `rev` must rise at publishing; which fields are left out; `extensible` in the object form with the field's **key**; the options of the field `class`
  must hold **the retired classes too**, or a `showWhen` that names one is refused: `invalid_formula` from `stackIssues` (inside, `unknown_option` of packages/formula/src/check/resolve.ts);
  publishing must run `stackIssues`, because more than 100 fields with `showWhen` on one type are refused there only; and `For TIP12:`: in the layer a retired field or
  option looks like a live one, who shows a unit has to ask the pack
- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)

## Out of scope

- Record types, pages and roles; the options of the field `class` (TIP8 fills them from the packs); publishing.
