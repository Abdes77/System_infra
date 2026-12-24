# Spec of track TIP4: choosing and changing an industry

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections D2, D5, D12 to D14, 3.3, 4.2, 4.4, 5 and 12 (screens 8, 9 and 14) of it.** 

Step ids are `TIP4S01` and so on. Migrations: tenant `4840` to `4849`. Branch `claude/final-build-tip4`.
Needs: TIP2, TIP11.

## Where the track starts

- `planLayers` and `installLayers` (TIP8), three packs (TIP1), the module `unit` (TIP2). Overrides of features: `packages/server-admin/src/procedures/overrides.ts`. Rolling back the newest version: `rollbackUpgrade`.
- Members and roles: `packages/server/src/procedures` (members), `setUserRoles`.
- When this track starts, other modules may be merged: take those that are there into the proof.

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

- **Q48.401 State and history.** `4840_industry.sql`: `industry_state`; `industry_changes` exists (TIP8); the active pack is read from the pins and stored nowhere else.
- **Q48.402 The plan.** `industry.plan`: words before and after (six examples and the number), fields and classes that come, what stays with the number of units that have it, modules with plan or not, roles and who gets them, issues in words; it writes nothing.
- **Q48.403 Applying.** `industry.apply` with the plan's hash (`plan_outdated` when something changed): one version, roles, overrides (staff only, with a reason), state; each step again after a crash; TIP8's job `industry.finish` covers the new steps; one at a time per company.
- **Q48.404 Data stays.** No unit, no value, no record is written by a change. Units keep class and fields; the form shows them under "From before"; classes of an earlier pack are not offered but can be read, filtered and exported.
- **Q48.405 The way back.** `industry.undo` gives back version, roles given by it, overrides made by it and the packs offered before, exactly, **for as long as nothing would be hidden**: it is a rollback and meets `layer_has_data` (design D2). `industry.get` says beforehand whether it is possible, and if not why, in the words of D2 and with the number of units. After that the way back is *Choose the former industry again* (the target `activate`), which hides nothing; also with 500 units taken in in between.
- **Q48.406 Offered packs.** A second pack's classes without its words (design D13).
- **Q48.413 Sections by class.** `packSection(ctx, key, { classKey })` and `packSections`: the pack the class comes from, at its pinned version, also when no longer offered; without a section there the neutral value; a class of the company's own as the active pack's. Tested with a dealer of cars and boats.
- **Q48.407 A module later.** The same plan and act with modules alone, for companies with and without a pack.
- **Q48.408 Who may.** Staff with `tenants.write` and `config.edit`; the company's admin (`customize`) only with the setting `industry.selfService`, without overrides and without keys his plan lacks. Never a key beginning with `market.`. He is shown packs offered to all. Nobody gains more than he covers: the rule is `installLayers`'s (TIP8) and is not written again here.
- **Q48.409 Role sets.** In the member form and at the end of the plan; each role of a set is given in the name of the acting person and judged by `covers`, the base's roles too.
- **Q48.410 Screens.** 8, 9 and 14 of design 12, the plan drawn by one part in both apps.
- **Q48.411 The proof.** **A server test** over `config.resolved`, the menu, the built-in and server texts and the e-mails: a dealer from nothing to a unit for sale; vehicles, boats and back with units in between; a cleaning company in which no trace of a unit appears. When part 54 is not merged, the sample modules of TIP8 (Q48.812) stand in, so that optional parts are proven. **One short flow in the browser**: change the industry, see the words change, go back.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP8: change with 100,000 units; rows of units written; lost or hidden after a change, 500 units taken in, and back | at most 5 s; 0; 0 | `node tools/kpi/industry.mjs --only KIP8 --gate` |
| KIP4, with changes of industry | 0; 0 | `node tools/kpi/industry.mjs --only KIP4 --gate` |
| K1, K2 | 0 leaks; all right | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

An admin sees "Your industry" in Settings. After a change: new words, new fields, perhaps new menu items at the next page.

## Frozen clauses changed

None beyond TIP8's.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/industry.spec.ts` | 40 s |
| `e2e/a11y/industry.spec.ts` | 15 s |
| Together | 55 s |

## Owns, and shared files

`packages/server/src/industry/**` (but `words.ts`, `prompt.ts`, `install.ts`), `packages/server-admin/src/procedures/industry.ts`, screens 8, 9, 14.

## Out of scope

Turning units of one class into another in bulk (the list's bulk change does it), changing the base, packs made by a company.

## Decisions taken by default

- The setting `industry.selfService` is off.
- Undo is offered while nothing would be hidden by it.
- A module whose key is off after a change stays pinned.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP4S01 | Tables | build | `4840` | Sonnet, medium | Opus, high | 401 |
| TIP4S02 | The plan | build | counts by index, words, issues in words | Opus, high | Opus, high | 402 |
| TIP4S03 | Applying | build | hash, steps, crash at each | Opus, high | Opus, high | 403 |
| TIP4S04 | Killed, and two at once | test | the job over every step, one change per company at a time | Opus, high | Opus, high | 403 |
| TIP4S05 | Data stays | test | fields, classes, filters, exports | Opus, high | Opus, high | 404 |
| TIP4S06 | The way back | build | `industry.undo`, choosing the former one again, the texts | Opus, high | Opus, high | 405 |
| TIP4S07 | Offered packs and modules later | build | both through the same plan and act; sections by class | Opus, high | Opus, high | 406 407 413 |
| TIP4S08 | Rights and self-service | build | matrix, `market.` refused | Opus, high | Opus, high | 408 |
| TIP4S09 | Independent review: rights | review | design section 5, "TIP4" | - | Fable, high | 403 405 408 409 |
| TIP4S10 | Role sets | ui | member form | Sonnet, medium | Opus, high | 409 |
| TIP4S11 | What will change | ui | screen 9, used by both apps | Opus, high | Opus, high | 410 |
| TIP4S12 | Settings and the company's tab | ui | screens 8 and 14 | Opus, high | Opus, high | 410 |
| TIP4S13 | The proof | test | server test with three packs; `e2e/industry.spec.ts` with one flow | Opus, high | Opus, high | 411 |
| TIP4S14 | Measuring | test | KIP8, KIP4 | Sonnet, medium | Opus, high | 403 404 |
| TIP4S15 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
