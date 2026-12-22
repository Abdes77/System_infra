# TS9MS02 · The match and the definition hash

## Outcome

`matchRollup` decides, for one totals query of one caller, whether a stored rollup gives exactly
the live answer, and returns the plan to read it, or the reason it does not (the advice an author
sees in preview). `defHash` fingerprints a rollup's definition against the current schema so a
schema change stops the use of stored totals at once. Both are pure and browser-safe. With
TS9MS01 they decide who may get an answer from stored totals (design 5.2): never a plan where one
rule of design 2.4 fails, and a plan that selects exactly the records `holds` accepts.

## Read

- `autobuild/SPEC.md` (Q32.12, Q32.13)
- `docs/design/part-32.md` sections 2.4 (rules 1 to 5), 2.5, 2.7, 2.9 (bucket of a missing date),
  2.10, 2.12 (advice reasons), 3.1 (`totals_rollups`, `bucket`), 4.2
- `packages/records/src/rollup/types.ts`, `constraints.ts`, `constants.ts`, `index.ts`;
  `packages/records/test/rollup/gen.ts` (TS9MS08)
- `packages/records/src/store/totals.ts` line 129 (what may be grouped: `groupable`, not `id`)
- `packages/formula/src/values/dates.ts` (`dateToDays`, `daysToDate`, `addDays`),
  `packages/formula/src/eval/index.ts`
- `packages/workflow/src/canonical.ts` (`canonicalJson`); `.dependency-cruiser.cjs` lines 40 to 60;
  `pnpm-workspace.yaml` (catalog)

## Owns

- `packages/records/src/rollup/match.ts` (new; `matchRollup`, `defHash`), `index.ts` (exports)
- `packages/records/test/rollup/match.test.ts`, `match-generated.test.ts`, `def-hash.test.ts` (new)
- `packages/formula/src/eval/index.ts`: only a re-export of `addDays`, `dateToDays`, `daysToDate`
  (the entry is already browser-safe; no new entry, no behaviour change)
- `packages/records/package.json` (`dependencies`: `@erp/workflow` `workspace:*`, `@noble/hashes`
  `catalog:`), `pnpm-workspace.yaml` (catalog `"@noble/hashes": 2.4.0`), `pnpm-lock.yaml` (by
  `pnpm install`)
- `.dependency-cruiser.cjs`: `T('workflow')` in the list of `packages/records`, with a comment that
  `packages/workflow` must stay free of workspace imports (it is allowed below records)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

`packages/records/src/rollup/constraints.ts`, `constants.ts`, and `constraints.test.ts`,
`generated.test.ts`, `gen.ts` (reviewed in TS9MS08; if one is wrong report BLOCKED and say what);
`packages/records/test/contract/**`, `docs/contracts/**`.

## Interfaces

- `defHash(def: Omit<RollupDef, 'id' | 'defHash' | 'state' | 'rowCount' | 'memberCount'>, type):
  string`: lower-case hex SHA-256 of `canonicalJson({ typeId, storage, table, grain, dateField:
  [id, fieldType] | null, dims: [[id, fieldType]…], measures: [[id, fieldType]…] })` (design 2.7);
  `table` null for a `json` type; types by `fieldTypeIn`; `null` for a field the type lacks.
  Changes with a field's type, a field leaving the type, `storage`, `table`, grain, dims, measures;
  not with choice options, labels, `required`, `indexed` or other members.
- `matchRollup(input: { type; filter: Constraints | null | 'unmappable'; read: Constraints | null |
  'unmappable'; groupKeys: GroupKey[]; measures: Measure[]; rollups: RollupDef[]; unknownMembers:
  boolean; behind?: readonly string[] }): { plan: RollupPlan } | { advice: Advice }`. `null`: no
  condition; `'unmappable'`: not reducible; `behind`: ids the caller found stale (2.10).

## The decision (write exactly this; record any further choice in DECISIONS)

1. Candidates: rollups of `type.id` in state `building` or `live`. None: advice `none`.
2. Per candidate, the first failing check, in this order:
   - definition valid for the current type (staff rows are not trusted): every dim a field of the
     type or a system field, `groupable` in `FIELD_TYPES` and not `id`; grain `day` with a `date` date field, `hour`
     with a `dateTime` one, `none` with none; else `group`. Every measured field `totalable`; else
     `measure`;
   - read `'unmappable'`: `scope`; filter `'unmappable'`: `filter`;
   - rules 1 and 2 on `intersect(read, filter)` (design 2.4 says "for the intersection"): every set
     on a dimension, or on the date field of grain `day` (a set of days); every range on the date
     field: grain `day` any range (`gt D` from D+1, `gte D` from D, `lt D` to D, `lte D` to D+1),
     grain `hour` only `gte`/`lt` at a whole UTC hour. A failing field is named by the side that
     contributes the failing atom (the surviving bound, or the set): read `scope`, filter `filter`,
     both `scope`. Example to test: filter `gt 09:00` and read `gte 10:00` on grain `hour` give a
     plan from 10:00;
   - rule 3 (`group`): each key a dimension without a period, the date field with a period, or a
     `date` date field without one on grain `day` (`'day-key'`); grain `none` takes no period; at
     most two keys; `unknownMembers` always fails;
   - rule 4 (`measure`): every `sum`/`avg` field a measured field; `count` needs none.
   `intersect` gives `'empty'`, or any constraint is an empty set: rules 1 and 2 are skipped and the
   plan gets `empty: true` (zero totals; TS9B must answer zero, never drop the filter).
3. Passing all: `building`, or `defHash(candidate, type) !== candidate.defHash`: `preparing`; id in
   `behind`: `behind`; else usable.
4. Usable: a plan from the one with fewest dims, then fewest measures, then smallest id; `dimSets`
   by dimension position; `groups` in query order; `measures` as asked; buckets as ISO instants
   from the date text with `addDays` of `@erp/formula/eval` (no hand-written date arithmetic; past
   9999-12-31 the bound is open). Otherwise the advice earliest in the order `preparing`,
   `behind`, `scope`, `filter`, `group`, `measure` among the candidates' outcomes.

## Existing code first (RULES.md builder rules 14 and 15)

Canonical JSON is `canonicalJson` of `@erp/workflow`; SHA-256 is `@noble/hashes` 2.4.0 (MIT,
already in `pnpm-lock.yaml`; v2 imports `@noble/hashes/sha2.js`, `@noble/hashes/utils.js`), not
`node:crypto`; dates are `@erp/formula/eval`'s re-export of `dates.ts`. Run `pnpm install` after
the manifest edits. Nothing from n8n or `docs/SPEC.md` section 4.

## Tests

- `match.test.ts`: per check above a passing and a failing case; each of `eq`, `in`, `gt`, `gte`,
  `lt`, `lte` on a `date` field (grain `day`) and a `dateTime` field (grain `hour`, whole and
  non-whole hours); each advice; invalid definitions (non-groupable dim, `id` dim, grain not
  fitting, non-totalable measure); two keys and three; the advice order across two candidates; the
  choice among usable ones; `empty` on grains `day`, `hour` and `none`; the A10 example above.
- `match-generated.test.ts`: with `gen.ts`, rollups and queries drawn over the generated types and
  records; for every plan, "the record's bucket (a missing date is `-infinity`, in no range) lies in
  `buckets`/`days`, and its dimension values are in `dimSets`" equals `holds(intersect(read,
  filter))` (false for `empty`), 0 differences, years below 100 and `9999-12-31` included; prints
  `MATCH: <plans> plans, <pairs> pairs, <differences> differences`; cases each under 2 s.
- `def-hash.test.ts`: 64 hex characters, stable; changes on each listed change; not on the others.

## For the reviewer (independent review, `docs/REQUIREMENTS.md` section 12)

Examine from design 5.2: the range alignment of rule 2 (every operator on both grains, year
edges); that no plan is returned when any check fails; invalid staff definitions refused; the
advice order and attribution; `empty`; that the generated test compares the plan with `holds`
honestly. Your report states it is the section-12 independent review and that a Fable look is
owed (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").

## Done when

- `pg_ctlcluster 16 main start` ran first (verify and tests need the local database).
- `pnpm verify` exits 0.
- `pnpm test packages/records/test/rollup` passes, the files of TS9MS01/08 unchanged.
- The browser bundle command of TS9MS01's brief exits 0; `node tools/checks/pins.mjs`,
  `node tools/checks/licences.mjs`, `pnpm check:imports` exit 0.

## Out of scope

`scopeFieldsOf`, `planRollups` (TS9MS03); freshness query, SQL, answers (TS9B); `thenBy` (TS9C).
