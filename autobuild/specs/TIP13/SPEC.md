# Spec of track TIP13: staff make and change packs

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections D7, D8, D14, 4.1, 4.4 and 12.2 (screens 12 and 13) of it.** 

Step ids are `TIP13S01` and so on. Migrations: platform `4860` to `4869` (only if a draft needs a column). Branch `claude/final-build-tip13`.
Needs: TIP8 (through it TIP1).

## Where the track starts

- `apps/admin/src/routes/templates` (library, detail, create) and `packages/server-admin/src/config/template-store.ts` (draft and publishing under a lock).
- A form made from a schema: the drawing of module settings from `@erp/settings-registry` shows how; look first whether it can be used as it is.
- Rollouts of T11E take a layer (TIP8).

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.
- **Screens**: from design section 12 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard and screen reader (WCAG 2.2 AA), with `start` and `end`, texts from the catalog in English and `ar-XB`, one browser test per screen and a scan in both directions. Rights come from the server's `can`; the screen works out none. The shell, the menu's code and the tokens are not changed here (design 12.3). Everyday screens are blocks, settings and staff pages are routes. A picture of each finished screen goes on the owner's page (`docs/REQUIREMENTS.md` section 23).

## Requirements

- **Q48.1301 Store.** Draft of a pack beside the draft of its layer: `packs.save` with the expected revision (two editors: `CONFLICT` with what differs), `packs.check`, `packs.publish` (checked against the version before, layer made by `packObjects`, both under one version, audited; `checkPack` with `refs` from `layer_versions`; *Offered to all* or to staff only, a mark beside the pack).
- **Q48.1302 Starters.** A pack staff never changed follows its starter by itself (TIP8's seed); for one they changed the differences are shown and taken as a draft; nothing of theirs is overwritten. *Copy* asks a new key and prefix and changes every key and id.
- **Q48.1303 Words.** Screen 13, the table of words with a sentence for each that shows the form; missing forms marked; English and Swedish always, others on demand.
- **Q48.1304 Unit.** Classes, fields, identifiers, states, equipment; *Retire* instead of delete once published; ids are made by us and never typed.
- **Q48.1305 Modules, role sets, AI, sections.** Sections drawn from their schemas, one form for all; a section nobody can draw is shown as JSON with its issues.
- **Q48.1306 Preview.** Three real screens (a list, a unit, a message) with the draft's words and fields on invented data, without a tenant; what the version changes and for how many companies; then a rollout.
- **Q48.1307 A draft by AI.** *Suggest from a description* fills a draft for a new industry through the AI adapter: always a draft, always checked, never published by itself; on the stand-in model in tests.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| A pack for an invented industry made only in the screens, published, applied to a company, seen in its app | works | `pnpm test:e2e --grep admin-industries` |
| Published packs that `checkPack` refuses, over 500 random edits | 0 | `pnpm vitest run packages/server-admin/test/packs` |

## What changes for people using the app

Staff have a new page "Industries". Customers notice nothing.

## Frozen clauses changed

None beyond TIP8's.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/admin-industries.spec.ts` | 45 s |
| `e2e/a11y/admin-industries.spec.ts` | 15 s |
| Together | 60 s |

## Owns, and shared files

`packages/server-admin/src/packs/**`, `apps/admin/src/routes/industries/**`.

## Out of scope

Which company has which pack (TIP4), new words or sections (code of their module).

## Decisions taken by default

- `templates.write` is the right for packs.
- The suggestion of 1307 is the last step and can be left out without harm to the others.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP13S01 | Store and procedures | build | two editors, publishing, audit | Opus, high | Opus, high | 1301 |
| TIP13S02 | Starters and copy | build | new ids and prefix everywhere | Opus, high | Opus, high | 1302 |
| TIP13S03 | List of industries | ui | screen 12 | Sonnet, medium | Opus, high | 1302 |
| TIP13S04 | Words | ui | table, sentences | Opus, high | Opus, high | 1303 |
| TIP13S05 | Classes and identifiers | ui | add, retire, icon, pattern tried on an example | Opus, high | Opus, high | 1304 |
| TIP13S06 | Fields, states, equipment | ui | retire | Opus, high | Opus, high | 1304 |
| TIP13S07 | Modules, role sets, AI, sections | ui | forms from schemas | Opus, high | Opus, high | 1305 |
| TIP13S08 | Preview and publishing | ui | three screens, number of companies, rollout | Opus, high | Opus, high | 1306 |
| TIP13S09 | Suggestion | build | task `packs.suggest` with an evaluation | Opus, high | Opus, high | 1307 |
| TIP13S10 | Browser test, scans, random edits | test | `e2e/admin-industries.spec.ts`, 500 edits | Sonnet, medium | Opus, high | 1301 1306 |
| TIP13S11 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
