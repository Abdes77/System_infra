# Spec of track TIMPK: understanding tables (`@erp/intake`)

Part 40 (`docs/design/part-40.md`): the pure code that works out what the columns of a foreign
table mean and turns a row into values for a record. The design holds the exact names and shapes
(section 14.1 and 14.3, decisions M2, M3, M14, M15) and this spec points at them. Step ids are
`TIMPKS01` to `TIMPKS11`. No migration, no online step, no procedure, no screen. Branch
`claude/final-build-timpk`. Needs: nothing; the track starts on `main` as it is. The chain rules
of this track are `autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

Words: a *table* is a `SourceTable` (design 14.1): column names and rows of text cells. A
*profile* of a column is what `detectColumns` says about it. A *target* is a record type of the
workspace as the caller describes it (`TargetType`). The *plan* is the JSON that says which
column fills which field through which transform (`IntakePlan`). A *concept* is a general name
for what a column holds (`person.first_name`); the dictionary lists the headers that mean it.

## Where the track starts

- No package `packages/intake` exists, on `main` or on any branch. New packages are listed in
  `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see how `packages/stock` and
  `packages/country-packs` are listed).
- `@erp/money` exports `currencyDigits` and `isCurrency`. `libphonenumber-js`, `zod` and
  `@noble/hashes` are in the catalog of `pnpm-workspace.yaml`; `date-fns` is not yet.
- Track TIMPR builds `@erp/intake-files` at the same time, on another branch. The two packages
  share only the three types of design 14.1, which each declares itself; neither imports the
  other. Do not create `packages/intake-files`.
- Nothing in the workspace uses the package yet: TIMPP, TIMPA and TIMPS will.
- `pnpm verify` takes 1,150 to 1,370 s on a track's machine (`autobuild/CHAIN_D.md`, "Gates").

## Requirements

- **Q40.1 The package.** `packages/intake` (`@erp/intake`), entry `src/index.ts`,
  `"sideEffects": false`, browser-safe (no Node module; its tests run in the `browser` project of
  `vitest.config.ts` and in files marked `// @vitest-environment node`). The layout check lists
  it; the dependency rules let it import `@erp/money` and nothing else of the workspace. Its npm
  packages are those design 14.3 names; each new one is added to the catalog with its licence
  checked (builder rule 14, `pnpm check:licences`).
- **Q40.2 The table shape.** `src/table.ts` declares `Cell`, `SourceTable` and `SourceBundle`
  word for word as design 14.1, and `assertTable(table)` that throws a `TypeError` naming the
  first broken rule (a row of the wrong length, an empty or repeated column name).
- **Q40.3 Column profiles.** `detectColumns` with `ColumnProfile` exactly as design 14.3: every
  kind, the 95 % rule, `confidence`, the formats (date patterns with day-first, month-first and
  year-first forms with `/`, `.`, `-` and month names in English and Swedish; decimal sign and
  thousands separator; a currency code or sign beside an amount; the separator of several
  choices; the words for yes and no in English and Swedish), the rule for dates whose order
  cannot be told, `examples`. Deterministic.
- **Q40.4 Headers.** `normalizeHeader`, `matchHeaders` and `rankTypes` as design 14.3: the four
  reasons in their order with their scores, one column per field, the tie rule, never a field
  that is not `writable`.
- **Q40.5 The dictionary.** `packages/intake/dictionaries/en.json` and `sv.json`, each with at
  least 60 concepts and every usual header for them (a person's names, e-mail, phones, job title;
  an organisation's name, number, web address, address parts, industry, size; money amount,
  currency; stage, status, source, owner, tags, dates of creation, change, close and due; note,
  description, subject; `record.id`); `loadDictionary`. The files hold general words only: no key
  of a record type or a field of any template (M15). A test refuses a header under two concepts
  in one language and a concept without a header.
- **Q40.6 The plan.** `planSchema` and the types of design 14.3, with the limits (50 objects, 200
  fields, 2,000 map entries, 524,288 bytes, the key pattern). `planIssues` with every code and
  level, and the table of which transform fills which field type. `loadOrder` with levels,
  `later` and the cycle issue.
- **Q40.7 Transforms and applying.** `applyPlan` with `AppliedRow`, `IntakeValue` and `RowIssue`
  as design 14.3: each of the fourteen transform kinds, `from` as one column, several joined, or
  a constant, `onError`, the empty-cell rule, the rules for text, e-mail, phone, money (minor
  units by `currencyDigits`, half away from zero, the safe range), dates and instants (zones,
  daylight-saving gaps and repeats named in the tests), booleans, choices with `other`, the value
  cut to 80 characters. It never throws for any text.
- **Q40.8 The proposal by rules.** `proposePlan` as design 14.3, with `open`. What it returns
  passes `planSchema` and has no error in `planIssues`.
- **Q40.9 Signatures.** `tableSignature` and `signatureHash` as design 14.3.
- **Q40.10 Proof.** `packages/intake/test/`: fixed cases for every rule and every issue code
  above; a fixture set `test/fixtures/tables/` of at least 60 tables with the mapping a careful
  person would make, written before the code that must pass them (KIMP2a, KIMP2b): at least 20
  with English headers, 20 with Swedish, 20 mixed or untidy (abbreviations, headers in capitals,
  trailing spaces, columns without a header, two date orders), against three made-up targets
  declared in the fixtures (a person, an organisation and a sale, with general keys; not the CRM
  template's objects); 5,000 generated rows through `applyPlan` and 2,000 generated tables
  through `detectColumns` and `proposePlan`, seeded, that must not throw and must give values of
  the declared shapes (KIMP9).
- **Q40.11 Documents.** `docs/ARCHITECTURE.md` (the package in the package list, one section),
  `docs/BUILD_REPORT.md`, `docs/HOWTO.md` ("Add a header to the intake dictionary", "Add a
  transform to the import plan").

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP2a column kinds | at least 95 % of the fixture columns get the expected kind and format | `pnpm test packages/intake` (the fixture run prints the figure) |
| KIMP2b rules-only mapping | at least 60 % of the fixture columns that have a field get it, and at most 2 % get a wrong one; the right type for at least 80 % of the tables | the same run |
| KIMP9 never throws | 0 exceptions over the generated rows and tables | `pnpm test packages/intake` |
| K6 bundle | not worse than at the start (no app imports the package yet) | `pnpm kpi:k6 --gate` |

A wrong field is worse than no field: a column left open is asked of the AI and the person, a
wrong one is imported wrongly. So the second number of KIMP2b is a limit, never traded for the
first.

## What changes for people using the app

Nothing. The package is used by the server side of intake (TIMPS) and, later, the mapping screen.

## Frozen clauses changed

None.

## Out of scope

- Reading files (`@erp/intake-files`, TIMPR). Profiles of vendors' exports and the bindings of
  concepts to the CRM template (TIMPP, in `templates/crm/intake/`). The AI's proposal (TIMPA).
- Tables, procedures, jobs, staging, resolving references, users and options (TIMPS, TIMPC).
- Attachments, several references in one field, organisation units.
- Matching by likeness of names between records (design M7).
- Any screen (builder rule 16).

## Decisions taken by default

- English and Swedish dictionaries first (the first markets, `docs/REQUIREMENTS.md` section 1);
  a language is added as one data file.
- A column that could be two things is left open, not guessed (KIMP2b's limit on wrong fields).
- Dates whose order cannot be told default to day first and are listed in `open`.
- The fixture targets are made up, so that no CRM word enters the package (M15).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. The gates
follow `autobuild/CHAIN_D.md`, "Gates".

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPKS01 | Package skeleton and the table shape | build | `packages/intake` with `package.json`, `tsconfig`, entry, the layout and dependency lines, the new catalog entries with their licences, `src/table.ts` and its test | sonnet, medium | sonnet, medium | Q40.1, Q40.2 |
| TIMPKS02 | Fixtures first | test | The 60 fixture tables with their expected kinds, mappings and types, the three made-up targets, and the runner that prints KIMP2a and KIMP2b (failing until S03 to S05 and S09) | opus, high | opus, high | Q40.10 |
| TIMPKS03 | Column profiles | build | `detect.ts` and its fixed cases | opus, high | opus, high | Q40.3 |
| TIMPKS04 | The dictionaries | build | `dictionaries/en.json`, `sv.json`, `loadDictionary`, the two refusals | opus, medium | opus, medium | Q40.5 |
| TIMPKS05 | Headers and types | build | `headers.ts` (`normalizeHeader`, `matchHeaders`, `rankTypes`) and its fixed cases | opus, high | opus, high | Q40.4 |
| TIMPKS06 | The plan: format, issues, order | build | `plan.ts` (`planSchema`, `planIssues`, `loadOrder`) and its fixed cases, one per issue code | opus, high | opus, high | Q40.6 |
| TIMPKS07 | Transforms | build | `transforms.ts`: the fourteen kinds with their fixed cases (money rounding, zones, phones by country) | opus, high | opus, high | Q40.7 |
| TIMPKS08 | Applying a plan | build | `apply.ts` (`applyPlan`) and the generated rows of KIMP9 | opus, high | opus, high | Q40.7, Q40.10 |
| TIMPKS09 | The proposal by rules, and signatures | build | `propose.ts`, `signature.ts`; the fixture run reaches KIMP2a and KIMP2b; the generated tables of KIMP9 | opus, high | opus, high | Q40.8, Q40.9, Q40.10 |
| TIMPKS10 | Harden | harden | Edge cases the reviews left open; the public surface from `src/index.ts` only; an agent that did not see the work reads the package for inputs that make it slow or throw | opus, high | opus, high | Q40.1 to Q40.10 |
| TIMPKS11 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; KIMP2a, KIMP2b, KIMP9 and `pnpm kpi:k6 --gate` in the report; the lines of Q40.11 | sonnet, medium | sonnet, medium | all |

Order: as numbered. TIMPKS04 may be built beside TIMPKS03 only if the plan keeps one builder at
a time; TIMPKS05 needs both.
