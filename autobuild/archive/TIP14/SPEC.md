# Spec of track TIP14: panels on a record's page, and what is locked

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections D24, 10.5, 12.1 (screen 3) and 12.3 of it.** So that a module adds to the page of a unit without changing it.

Step ids are `TIP14S01` and so on. Migrations: none. Branch `claude/final-build-tip14`.
Needs: nothing; it can start now. TIP12, TIP3, TIP7 and the modules of parts 49 to 57 register panels.

## Where the track starts

- Blocks: `packages/blocks/src/registry.ts`, `standard.ts`; the block `tabs` is the model of the look (board 17), `Boundary.tsx` catches a block that fails.
- The registry of blocks is filled in code; there is none for panels.
- TUI01 builds the menu with its locks (QU01.4) and asks one function what is locked.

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

- **Q48.1401 Panels.** `registerRecordPanel` and the block `module_panels` in `@erp/blocks`: panels by place (`on`, the list `PANEL_PLACES` of design 10.5), feature (one or a list, one on is enough), order and `needs` (also a field of another type, and the class of the unit, through `setPanelClassReader`, absent until somebody connects it); **not met is absent**: no tab, no heading, nothing loaded, and no block at all when none is left; empty is only for who has the right; hide and order in the block's settings; a panel that fails is caught by its own boundary; nothing of a panel is loaded before its tab is opened.
- **Q48.1403 On the pages that are there.** The block once on the pages company, contact, deal and quote of `templates/crm`, with its place and nothing else (it is a neutral block; no module's content goes into `crm`). Without a registered panel these pages are as before: no space, no request, no byte. A company that changed such a page keeps its changes at the upgrade.
- **Q48.1402 Locked modules.** `lockedModules(modules: { key, name, features }[], features)`, pure, in `@erp/config`, for TUI01's menu: name and features only, never a record or a count.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Code or data of a panel the page asks for before its tab is opened (`KTIP14A`) | 0 | the component test (calls of the loaders) and the browser test (requests); the service worker's own fetching of the whole build after installing is not the page's |
| Serious findings of the accessibility scan (`KTIP14B`) | 0 | `pnpm test:a11y` |

## What changes for people using the app

Nothing: no module has registered a panel yet.

## Frozen clauses changed

None.

## Owns, and shared files

`packages/blocks/src/blocks/module_panels/**`, `packages/blocks/src/panels.ts`.

## Out of scope

Any real panel, the menu (TUI01), layers (TIP8 gives the list of modules later).

## Decisions taken by default

- Tabs in the order of the panels; a company can hide and order them in the block's settings.
- A type without panels: the block draws nothing.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP14S01 | Registry of panels, needs, blocks that are absent | build | `registerRecordPanel`, `panelsFor`, `shown` in the block definition; one key once | Opus, high | Opus, high | 1401 |
| TIP14S02 | The block and its settings | build | loading, error, absent, one tab only, phone, keyboard, right to left | Opus, high | Opus, high | 1401 |
| TIP14S03 | Locked modules, and the block in the builder | build | `lockedModules`, every case of keys on and off; panels picked by name; a stand-in on the canvas | Opus, high | Opus, high | 1401 1402 |
| TIP14S04 | On the pages of `crm`, tests and scan | test | sample panels: one fails, one is not allowed and is absent; the pages without panels as before; the upgrade in both storages | Opus, high | Opus, high | 1401 1403 |
| TIP14S05 | Acceptance and documents (the session merges `main` before it) | accept | `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` "Add a panel to a record's page", decisions | Sonnet, medium | Opus, high | 1401 1402 1403 |

## Corrected while planning (24 December 2026)

- The outline above replaces the first one; the reasons are in `autobuild/PLAN_REVIEW.md`. The steps run one after another.
- Q48.1403: a quote has no page in `main`, so three pages carry the block; `offer` waits for whoever builds that page. In the settings `typeId` and `recordId` stand beside `on`, because a panel needs both.
- Q48.1403, "keeps its changes at the upgrade": a page stored as a patch keeps them and gets the block; one stored as a whole body keeps them and does not get it (`docs/contracts/configuration.md` 10.2, row 4).
- Q48.1401: `needs.actions` can name create, read, update, delete and export only; the browser is told of no other.
