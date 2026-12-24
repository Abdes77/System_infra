# Spec of track TIP1: the industry pack

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.2, 4.1, 4.3 ("neutral-words") and 10.4 of it.** Pure data and pure functions; everything of this part stands on it.

Step ids are `TIP1S01` and so on. Migrations: none. Branch `claude/final-build-tip1`.
Needs: nothing; it can start now. **TIP8 waits for steps 1 and 2 only**, so they come first and are pushed at once.

## Where the track starts

- There is no such package. The model is `packages/country-packs`: JSON under `packs/`, a pure validator with stable codes (`src/validate.ts`), a registry that checks once and freezes (`src/registry.ts`), broken fixtures.
- A new package needs its lines in `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` and the workspace.
- `tools/checks/no-crm-code.mjs` is the model of a check on words (`tokens`, `sourceFiles`, `finish` of `lib.mjs`); a check needs an entry in `tools/checks/index.json` and a failing fixture.
- Slips that exist today and must go into the allow file: `packages/ai-evals/src/calibration/probes.ts`, `packages/ai-evals/src/testing/demo.ts`, `packages/knowledge/src/rank.ts`. The step searches again.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.

## Requirements

- **Q48.101 Types and package.** `packages/industry-packs` (`@erp/industry-packs`), pure: no Node built-in, no I/O, no clock; it may import `zod` and, for one section, `@erp/posts`. `IndustryPack`, `PackIssue`, `WordForms`, `Words`, `Section`, `PackRefs` exactly as design 4.1 and 10.4. Later changes of a type only add.
- **Q48.102 Words.** `defineWord`, `wordsFor(pack, language)`: total, every word has `one`, `many`, `a`, `the`, `theMany` and each with `Cap` (upper-casing with the language's own rule); a form has at most 40 characters; falls back form by form to the neutral word of that language, then to English. The ten words of design 10.4 with neutral defaults in English and Swedish. `resolveWords(text, words)` replaces `$t(words:<word>.<form>)` once and never looks at what it put in; `wordsIn(text)` lists them.
- **Q48.103 Sections.** `defineSection(key, module, schema, neutral)`; one file and one line each; a schema is made with `PackRefs`, so a class or field that does not exist is refused; the neutral value passes its own schema (tested for every section). First sections: `suppliers` (purpose to list of supplier keys; purposes are a list with one line each) and, when `@erp/posts` is in main, `postKinds` through `checkPostKind`.
- **Q48.104 The check of a pack.** `checkPack(input, before?)` answers every issue with path and code, all codes of design 4.1, sorted; throws for no input, a proxy or a cycle included; the comparison with the version before (`removed_field`, `removed_class`, `removed_identifier`, `type_changed`, `key_changed`).
- **Q48.105 Patterns.** The small grammar of design 4.1 with its own matcher, linear in the length of the value; never `new RegExp` on text of a pack.
- **Q48.106 Objects of a pack.** `packObjects(pack, manifests)` gives the `field` objects of the layer: same input, same output; ids from the pack; `showWhen` from the classes; not one member the pack did not give. `publicUnitFields(pack, classKey)`.
- **Q48.107 Registry.** `PACKS`, `createPackRegistry(packs)`: keys and prefixes used once, frozen answers, everything refused at once with all issues.
- **Q48.108 Three packs.** `vehicles`, `boats`, `services` as the table in design 4.1, English and Swedish, written by us: no text, name or list taken from a product. Facts (the form of an identification number, its check digit) with source and day in `docs/research/dealership/pack-facts.md`; what could not be read is marked `confirmed: false`.
- **Q48.109 What a pack can never do.** 40 packs that try (a formula, a condition, an address, a feature key, a right, a rate, a price, a section `market`, `$t(` inside a word) are refused.
- **Q48.110 Neutral words.** `tools/checks/neutral-words.mjs` with its list and its allow file, as design 4.3; failing fixtures for an identifier, a string, a catalog text, a template, a table name; "carrier", "card" and "scar" pass; an allow entry that matches nothing fails.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP1: broken packs accepted; good ones refused | 0 of 200; 0 of 3 | `node tools/kpi/industry.mjs --only KIP1 --gate` |
| KIP2: industry words outside packs | 0 | `node tools/checks/neutral-words.mjs` |

## What changes for people using the app

Nothing. The package is used by nobody yet.

## Frozen clauses changed

None.

## Owns, and shared files

`packages/industry-packs/**`, `tools/checks/neutral-words*`, `tools/kpi/industry.mjs`. Other parts add one file in `src/words/` or `src/sections/` and one line in its `index.ts`.

## Out of scope

Layers and pins (TIP8), putting words into the app (TIP11), the editor (TIP13), sections of other parts.

## Decisions taken by default

- Swedish words are written by us and read once by a Swedish speaker (`docs/HUMAN_TODO.md` 12.TIP-3); nothing waits for it.
- A pack holds at most 1 MB.
- The forms are the same five in every language; a language that needs more gets them as an addition.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP1S01 | Types, package, exports | design | `src/types.ts`, layout and dependency rules; `pnpm typecheck` | Opus, high | Opus, high | 101 |
| TIP1S02 | Words | build | registry, forms, `resolveWords`; property test: every word, every form, three languages | Opus, high | Opus, high | 102 |
| TIP1S03 | Sections and purposes | build | registry, `suppliers`; a section that does not fit is refused | Opus, high | Opus, high | 103 |
| TIP1S04 | Patterns and check digits by name | build | matcher; 10,000 random patterns end in bounded time | Opus, high | Opus, high | 105 |
| TIP1S05 | The check of a pack, alone | build | every code with a case | Opus, high | Opus, high | 104 |
| TIP1S06 | The check against the version before | build | retire, never remove | Sonnet, medium | Opus, high | 104 |
| TIP1S07 | Objects of a pack | build | `packObjects`, `publicUnitFields`; the result opens with `parseConfigDoc` | Opus, high | Opus, high | 106 |
| TIP1S08 | Registry | build | three stages as in the country packs | Sonnet, medium | Opus, high | 107 |
| TIP1S09 | Pack for vehicles | build | JSON, facts with sources | Sonnet, medium | Opus, high | 108 |
| TIP1S10 | Packs for boats and services | build | JSON, facts with sources | Sonnet, medium | Opus, high | 108 |
| TIP1S11 | Attempts to do more | test | 40 packs refused | Sonnet, medium | Opus, high | 109 |
| TIP1S12 | The check neutral-words | build | check, list, allow file, fixtures; `pnpm check:selftest` | Sonnet, medium | Opus, high | 110 |
| TIP1S13 | Measuring | test | `tools/kpi/industry.mjs`, KIP1, KIP2 | Sonnet, medium | Opus, high | 104 110 |
| TIP1S14 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` "Add a pack", "Add a word", "Add a section to the pack", decisions | Sonnet, medium | Opus, high | all |
