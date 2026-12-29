# TIMPPS03 · Bindings of the CRM template and their loader

## Outcome

The general rules of `@erp/intake` know concepts (`person.email`), not record types. This step says once, as data, which field of the CRM template holds which concept, so that an unknown file is mapped well too, and gives one loader for everything under `templates/crm/intake/`. (Q40.42)

## Read

- `autobuild/SPEC.md` Q40.42; `autobuild/steps/TIMPP-DETAILS.md` A; `docs/design/part-40.md` M15 and `TargetType`/`TargetField` in 14.3
- `packages/intake/dictionaries/en.json` (the concepts), `packages/intake/src/headers.ts` (how a concept matches), `src/dictionary.ts`, `src/profile.ts`
- `templates/crm/objects/{company,contact,deal,lead,interaction,note,task}.json`; `tools/seed/templates.mjs`, `tools/seed/crm-seed.test.ts`

## Owns

- templates/crm/intake/concepts.json; tools/seed/template-intake.ts, tools/seed/template-intake.test.ts (new); docs/DECISIONS.md (added lines)

## Do not change

- `templates/crm/template.json`, `templates/crm/objects/**`, `tools/seed/templates.mjs` and every other file of `tools/`; `packages/**`.
- Track TIMPCB adds `templates/crm/intake/setup.json` with a reader of its own. Leave it alone if it is there, and do not trip over files you do not know.

## Interfaces

- `concepts.json`: `{ "version": 1, "types": { "<type key>": { "<field key>": ["<concept>", …] } } }` for company, contact, deal, lead, interaction, note, task; no other type. A field without a fitting concept is not listed. A concept stands at most once per type: it could not decide between two fields. No concept is made up; one you miss goes under `For the chain session:`.
- `tools/seed/template-intake.ts` builds on `readTemplate` and `templatesDir` (no second way to load a template):
  - `readIntake(folder): { concepts, profiles: Profile[] }`: `concepts.json` with a zod shape check (zod comes from `packages/intake`: see how tools reach it, else check the shape by hand), and every `intake/profiles/*.json` through `profileSchema`, sorted by id; the file name is the profile's id; a missing `profiles` folder is an empty list; an error names the file and the path in it.
  - `targetsOf(folder): TargetType[]`: every record type of the template as `@erp/intake` wants it: labels in every language, `required`, `indexed`, `options`, `referenceTo` as a type **key**, `writable: false` for computed and numbered fields, and `concepts` from the bindings. The types come from `effectiveConfig`/`toSchemaView` as in
    `crm-seed.test.ts`. A field type `TargetField` does not know is left out and named by a test.
- `tools/` and `templates/` have relative imports (`../../packages/intake/src/index.ts`); both are typechecked only by this track's gate (`tsc` with a project file in `.tmp`), so run it.
- How the server gets this data at run time is not settled here (TIMPS1, TIMPVW): write in the report, for the chain session, that `packages/server` reads nothing from `templates/` today.

## Done when

- `pnpm verify` exits 0 (run by you as TIMPP-DETAILS A says; the report has `Verify: exit 0`)
- `template-intake.test.ts` passes: 4 titles `concepts: …` (every concept is in the dictionaries of both languages; every type and field is in the template and writable; one concept once per type; exactly the seven types), 4 titles `loader: …` (targets with options and `referenceTo`; bindings arrive in `concepts`; a broken bindings file and a broken profile are refused by
  name, from a temporary folder; no profiles folder)
- `matchHeaders` with these targets gives, for a made-up table of plain English and Swedish headers a type, the fields a person would choose (2 titles `headers: …`, the seven types in each)

## Out of scope

- Profiles; `setup.json`; a change of the dictionaries.
