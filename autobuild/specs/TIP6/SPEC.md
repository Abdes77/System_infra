# Spec of track TIP6: units on a phone

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 4.4 and 12.1 (screens 10 and 11) of it.** 

Step ids are `TIP6S01` and so on. Migrations: none. Branch `claude/final-build-tip6`.
Needs: TIP10, TIP12, TIMPU3 (reading pictures with the AI). Not TAS2.

## Where the track starts

- `CodeReader` (TIP10); `intake.extract` for pictures (TIMPU3) with its limits, costs and stand-in model; the screens of TIP12.
- Offline work (T21B) queues record changes; files and pictures are left out there and stay out here.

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

- **Q48.601 Scan.** In the list, the intake and the unit search: a code becomes an identifier (address of our own app, plain text, or a known form); one unit found opens it, none offers intake, several are listed.
- **Q48.602 Read a label or paper.** `units.papers.read`: 1 to 4 pictures give proposed values for the fields of the class and the identifiers, each with how sure it is; the check digit is tried; what is no field is left out. Fields the caller may not write are not proposed.
- **Q48.603 A person checks.** Nothing is saved before *Use these*; unsure values are marked and not ticked; the picture is deleted within 24 hours unless the person keeps it with the unit.
- **Q48.604 Text in a picture is data.** An order in it changes nothing; personal data on a paper that no field asks for is neither shown nor kept.
- **Q48.605 Order of pictures.** Drag and buttons; the first is the cover; two people at once: the record store's merge.
- **Q48.606 Metered.** `units.papers` off; each reading counts on the AI meter; over the limit: a sentence and typing by hand.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP11: fields right among those proposed; saved without a press | at least 90 %; 0 | `node tools/kpi/industry.mjs --only KIP11 --gate` |
| 20 planted orders in pictures that had an effect | 0 | the same, safety cases |

## What changes for people using the app

*Scan* and *Read a paper or label* on phones and wherever there is a camera.

## Frozen clauses changed

None.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/units-phone.spec.ts` | 35 s |
| `e2e/a11y/units-phone.spec.ts` | 15 s |
| Together | 50 s |

## Owns, and shared files

`packages/server/src/units/papers.ts`, `packages/blocks/src/blocks/unit_papers/`, catalog `units.phone`.

## Out of scope

Guided photographs (part 51), counting stock (TRNT4), offline pictures.

## Decisions taken by default

- Pictures go to the AI provider the platform uses; the button says so once.
- The pictures of the test set are made by us with invented data.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP6S01 | Scan in the three places | ui | pretended camera | Opus, high | Opus, high | 601 |
| TIP6S02 | `units.papers.read` | build | schema per class, check digits | Opus, high | Opus, high | 602 606 |
| TIP6S03 | Safety and deletion | build | planted orders, 24 hours, personal data | Opus, high | Opus, high | 603 604 |
| TIP6S04 | The checking screen | ui | picture beside the values | Opus, high | Opus, high | 603 |
| TIP6S05 | Order of pictures | ui | drag, keys, two people at once | Sonnet, medium | Opus, high | 605 |
| TIP6S06 | Test set and evaluation | test | 60 pictures, KIP11; live run listed | Sonnet, medium | Opus, high | 602 604 |
| TIP6S07 | Limits and messages | test | off, over the limit, no camera | Sonnet, medium | Opus, high | 606 |
| TIP6S08 | Browser test and scans | test | `e2e/units-phone.spec.ts` | Sonnet, medium | Opus, high | 601 603 |
| TIP6S09 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
