# Spec of track TIP7: suppliers, checks and holds

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections D23, 3.1, 3.2, 4.4, 5 (case 7), 8, 10.4 and 12.1 (screens 6 and 7) of it.** 

Step ids are `TIP7S01` and so on. Migrations: tenant `4850` to `4859`, platform `4850`. Branch `claude/final-build-tip7`.
Needs: TIP2, TIP14 (for its panel, step 12).

## Where the track starts

- Connections and outgoing calls: T08A (`packages/server/src/connectors`, `packages/egress`): secrets, limits, log. An outside call never runs inside a transaction.
- The pack's section `suppliers` (TIP1).
- A stand-in beside the real one is the platform's pattern (`packages/server/src/adapters`).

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

- **Q48.701 The registry.** `defineUnitSupplier({ key, purposes, connector, asks, answers, cost?, keepDays, ask() })`: strict schemas for question and answer; purposes `register`, `data`, `risk`, `trade_system`, `technical_data`, open by one line; TWRK9 and part 49 use it.
- **Q48.702 Which one answers.** Purpose, then the company's choice for the branch, then for all branches, then the pack's; only suppliers that are switched on; `supplier_switches` for all companies at once.
- **Q48.703 Asking.** `units.lookup.ask` writes the question, a job asks: once per key; lost after sending: `unclear`, asked again only by a person when it costs; late or double answers are dropped; nothing of a secret in the row; time and source on every answer; answers and holds are read through `readUnitSides` (design D16); deleted after `keepDays`; `unit_lookups` is kept at a restore, so that nothing paid is asked twice.
- **Q48.704 Using an answer.** Proposed beside the present values, applied by ticks; a value a person set is never overwritten in silence; the history names the supplier.
- **Q48.705 Risk and holds.** An answer with a finding (debt, lien, stolen, recalled, by neutral keys) places a hold by itself; people can place one; while one is open `moveUnitState` refuses the four states; `decide_check` with a reason; `on_hold` right under concurrency.
- **Q48.706 A connection per branch.** `supplier_bindings` (registered with `tableUse` in `connectors/uses.ts`, kept at a restore), screen 7, *Try it*.
- **Q48.707 Trade systems.** The frame that reads units from the system a trade uses: pages, a mark where it stopped, matching by identifiers, which side owns a field (part 40's rule when merged, else "never overwrite what a person changed"); proven on the pretended system; no real one is built here.
- **Q48.708 The stand-in.** Register, risk, data and trade system with 200 invented units and faults on demand; refused in production.
- **Q48.709 Screens.** 6 and 7.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP12: asked twice where a question costs; units past a hold | 0; 0 | `node tools/kpi/industry.mjs --only KIP12 --gate` |
| K1, K2 | 0 leaks; all right | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until a supplier is switched on; holds by hand work with `units.core`.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (no `DELETE` on `unit_holds`).

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/units-checks.spec.ts` | 35 s |
| `e2e/a11y/units-checks.spec.ts` | 15 s |
| Together | 50 s |

## Owns, and shared files

`packages/server/src/units/{suppliers/**,lookups,holds}.ts`, panel `checks`, catalog `units.checks`.

## Out of scope

Any real supplier (each needs a contract: `docs/HUMAN_TODO.md` 12.TIP-1), reporting a sale to a register (part 52), market values (TBUY2).

## Decisions taken by default

- A finding holds the unit; "nothing found" never does.
- Answers are kept as long as the supplier's terms allow, at most 365 days without them.
- A supplier's name and marks are shown only as its terms say.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP7S01 | Registry and stand-in | build | types, four pretended suppliers | Opus, high | Opus, high | 701 708 |
| TIP7S02 | Tables and switches | build | `4850` twice | Sonnet, medium | Opus, high | 703 705 706 |
| TIP7S03 | Which one answers | build | order of 702 | Sonnet, medium | Opus, high | 702 706 |
| TIP7S04 | Asking | build | job, faults, once | Opus, high | Opus, high | 703 |
| TIP7S05 | Using an answer | build | history, rights per field | Opus, high | Opus, high | 704 |
| TIP7S06 | Holds | build | in the lock of the unit | Opus, high | Opus, high | 705 |
| TIP7S07 | Trade system: reading | build | pages, mark, matching | Opus, high | Opus, high | 707 |
| TIP7S08 | Trade system: changes and conflicts | build | second run, changed by a person | Opus, high | Opus, high | 707 |
| TIP7S09 | Procedures | build | matrix, classes | Opus, high | Opus, high | 703 704 705 706 |
| TIP7S10 | Attacks | test | K1 cases 6, 7 and 9; secrets | Opus, high | Opus, high | 703 705 |
| TIP7S11 | Independent review: isolation and rights | review | design section 5, "TIP7" | - | Fable, high | 703 705 706 |
| TIP7S12 | Panel of checks | ui | screen 6 | Opus, high | Opus, high | 709 |
| TIP7S13 | Settings of suppliers | ui | screen 7 | Sonnet, medium | Opus, high | 709 706 |
| TIP7S14 | Browser tests and scans | test | `e2e/units-checks.spec.ts` | Sonnet, medium | Opus, high | 709 |
| TIP7S15 | Measuring | test | KIP12 | Sonnet, medium | Opus, high | 703 705 |
| TIP7S16 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` "Add a supplier for units"; `docs/HUMAN_TODO.md` 12.TIP-1, decisions | Sonnet, medium | Opus, high | all |
