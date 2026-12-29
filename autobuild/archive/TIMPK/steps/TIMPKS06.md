# TIMPKS06 · The plan: its format, its issues, its order

## Outcome

The import plan is one checked JSON format: profiles, the AI and a person all produce it, so a wrong plan
must be refused here with a code that says where. `planSchema` checks the shape, `planIssues` checks it against
the tables and the workspace, `loadOrder` says in which order objects load. (Q40.6)

## Read

- docs/design/part-40.md: M2, M7 and 14.3 from "The plan" to the end of `loadOrder`
- autobuild/SPEC.md: Q40.6; packages/intake/src/types.ts
- packages/money/src/index.ts (`isCurrency`, `isTimeZone`)

## Owns

- packages/intake/src/plan.ts, src/date-format.ts, src/index.ts (exports `planSchema`, `planIssues`, `loadOrder`);
  test/plan.test.ts, test/date-format.test.ts, test/plan-samples.ts; docs/DECISIONS.md (added lines)
- only if a package fits better than what is installed (builder rule 14): its lines in packages/intake/package.json,
  pnpm-workspace.yaml, pnpm-lock.yaml (`pnpm install`), tools/checks/pins.mjs and the list in test/imports.test.ts, with
  version, licence and reason under `Used:` in the report and in docs/DECISIONS.md

## Do not change

- packages/intake/test/fixtures/**, test/score.ts, every earlier test and source file (src/types.ts may gain
  nothing: `planSchema` must match it).

## Rules

- **P1 `planSchema`** (zod): objects are strict, so an unknown member is refused (an AI's extra key is an error, not
  noise). `objects` 0 to 50; `fields` 0 to 200; `columns` 1 to 20; `map` at most 2,000 entries; keys of new types and
  fields `^[a-z][a-z0-9_]{0,39}$`; labels and `newOption` 1 to 200 characters; `join` at most 20; `separator` 1 to 10;
  `maxLength` 1 to 100,000; `defaultCountry` two capitals; names of sources, columns, fields and types not
  empty; the whole plan at most 524,288 bytes of UTF-8 as `JSON.stringify` writes it. A compile-time test proves
  that the schema's type and `IntakePlan` are the same type.
- **P2** A map key `__proto__` is dropped by zod's record; the test pins that nothing is polluted and that
  `constructor` and `toString` are ordinary keys.
- **P3 `planIssues`** takes a plan that passed `planSchema`. Every code is an `error` but `required_not_mapped` and
  `column_not_used`. `path` is the members joined by dots (`objects.0.fields.3.transform.format`). Issues come in
  the order of the plan, each fault once; a check that needs a missing thing (the fields of an unknown type) is
  left out rather than reported twice.
- **P4 Codes.** `unknown_source` / `duplicate_source`: the table's name, or a second object with the same source.
  `unknown_column`: any column named by `from`, `sourceId`, the currency, or a reference's `by` (in the other
  object's table); `by: 'sourceId'` to an object without `sourceId`. `unknown_type`; `unknown_field` (any `fieldKey`
  under a new type too). `duplicate_target`: two fields of one object with the same key in `AppliedRow.values`
  (field keys, new field keys and `ownerId` share one name space); a new field with the key of an existing field;
  a new type with the key of an existing type; one new key used with two types or labels. `field_not_writable`.
  `transform_not_for_type` by the design's table, for new fields too, `ownerId` taking only `user`.
  `unknown_option`: an `optionId` the field does not have (a new field has none).
  `bad_format`: P5; or `thousands` that equals `decimal` or is not one of space, `.`, `,`, `'`. `bad_zone`: not
  `isTimeZone`. `unknown_currency`: a fixed code that is not `isCurrency`. `unknown_reference_object`: no object with
  that source, or its target is not the field's `referenceTo`. `reference_cycle`: P7. `match_field_unknown`: the
  match field does not exist or no field of the object fills it. `match_field_not_indexed`: it exists but is
  not indexed; a new field never is. `too_large`: the limits of P1, for a plan built in code.
  `required_not_mapped`: a required writable field of an existing type nothing fills (path
  `objects.<i>.target.<fieldKey>`). `column_not_used`: a column of the table no member names (path
  `objects.<i>.columns.<n>`).
- **P5 Date formats** (`src/date-format.ts`: `isDateFormat(pattern): boolean`, used by TIMPKS07 before every parse):
  at most 40 characters; outside quotes only the letters `y M d H h m s a` and `/ . , : -` and space; a year (`yy` or
  `yyyy`), `M`/`MM`/`MMM`/`MMMM` and `d`/`dd` each once; `h` only with `a`, never `h` with `H`; and
  `format` then `parse` of a fixed day gives that day back. `YYYY`, `DD`, `D`, offsets and week tokens are refused
  before `date-fns` sees them (it writes to the console for some and throws for others). It never throws.
- **P6 `loadOrder` levels.** Only `reference` transforms make order. An object's level is one more than the
  highest level it points to; inside a level objects keep the plan's order; every source appears once. A
  reference of an object to itself goes to `later` with the field's key (`AppliedRow` key). A reference to an
  unknown object is ignored here (it is an issue).
- **P7 Cycles.** An object that can reach itself through other objects is in a cycle: `planIssues` reports
  `reference_cycle` once per such object (path of its first reference inside the cycle). `loadOrder` stays total:
  what cannot be ordered comes in one last level, in the plan's order.
- **P8** Lookups by a name from the plan or a table use `Map`s, never plain objects.

## Interfaces

- `planSchema`, `planIssues(plan, { tables, targets }): PlanIssue[]`, `loadOrder(plan)` exactly as design 14.3.
- `test/plan-samples.ts`: `goodPlan()` with its tables and targets (three objects, references, every transform
  kind), used again by TIMPKS08 and 10. It has no issue at all, warnings included.

**Decisions to write:** one line each for P1's strictness and the limits the design does not give, P3's paths,
`duplicate_target`'s reach, `match_field_unknown` for a field nothing fills, P5's letters, P7's last level.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS06').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS06.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS06:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `plan.test.ts` passes: a title `code: <code>` for each of the 19 codes, each made by one change to
  `goodPlan()` that yields exactly that issue with its path and level (`reference_cycle`: one issue for each object of the
  cycle and no other code); `order: …` for levels, self reference, unknown object, a cycle of two and of three;
  `good: …`, `goodPlan()` with no issue
- each limit of P1 has a test just under and one just over, titled `schema: <limit>: …` with these names: `objects`, `fields`,
  `columns`, `map`, `key`, `label`, `newOption`, `join`, `separator`, `maxLength`, `country`, `names`, `bytes`; and `unknown member`
  at two depths
- each of the 14 × 17 pairs of transform kind and field type is a test `pair: <transform> to <type>` (`it.each`), and
  `pair: <transform> to ownerId` 14 more; the expected answers are written out in the test from the design's
  sentence, not imported from `src`
- `date-format.test.ts` passes: `accepts: <pattern>` for each of the 22 date shapes of R7 and for R9's three joiners with its
  four times (12), `refuses: <pattern>` for at least 15 bad ones, among them `YYYY`, `DD`, `D`, week and offset letters, a
  missing or double part, `h` without `a`, 41 characters, an open quote

## Out of scope

- Applying a transform (TIMPKS07, 08); proposing a plan (TIMPKS09); resolving references on the server.
