# Spec of track TBLK9: the settings pages for values, money and meeting hours, made of blocks

Part 60, order 935. Design: `docs/design/part-60.md` (4.2, 4.6 to 4.9; 5; 9 KB7). Steps `TBLK9S01` to `TBLK9S12`. No migration, no online step: every value stays in its table. Branch `claude/final-build-tblk9`. Needs: `TBLK4`, `TBLK5`, `TBLK6`, `TUI01`. It may run beside `TBLK7`, `TBLK8`, `TBLK10`, `TBLK11`.

Words: a *standard page* is a configured page that ships with the app: `apps/client/src/pages/<name>.json`. Its *twin* is the hand-coded view it replaces. A *bound module* keeps its values in its own table and is drawn by the block `settings`.

## Where the track starts

- `TBLK4` bound `device` and `schedule`; the navigation settings are values of the registry module `shell` (`shell.navigation.*`).
- The twins, in `apps/client/src/views/settings/`: `navigation.tsx` (329 lines; also a choice per member), `design.tsx` (246), `device.tsx` (149), `scheduling.tsx` (524) with `scheduling/*` (about 1,210), `currencies.tsx` with `currencies/*` (about 800), `legal-entities.tsx` (377) with `legal-entities/{EntityDrawer,PackDialog}` (574).
- Procedures: `settings.module.*`, `members.list`, `design.settingsGet/Set`, `device.settingsGet/Set`, `schedule.settings.*`, `schedule.calendars.*`, `schedule.calendly.*`, `money.currencies.*`, `money.rates.*`, `money.entities.*`, `money.packs.*`.
- Browser suites: `e2e/navigation.spec.ts`, `e2e/design-pickers.spec.ts`, `e2e/device/`, `e2e/money-settings.spec.ts`, `e2e/a11y/{client,data-in}.spec.ts`; component tests `apps/client/test/{navigation,device-settings,scheduling,scheduling-calendly,currencies,legal-entities,legal-entities-pack}.test.*`.
- Other tracks may have changed the twins: S01 lists what each does on that day, and that list is the measure.

## Requirements

- **Q60.160 The same, proven first**, and **Q60.161 Conversion.** Before a page changes its suite covers all its twin does; the suite passes before and after with the same assertions; address, access rule, menu place, title and reading ahead stay; the twin and its allow lines go in the same step.
- **Q60.162 Navigation and device.** `settings` on `shell` and on `device`; the choice per member is a `list` of `members.all` with the operation `navigation.setForMember` and a reset.
- **Q60.163 Design.** Bound module `design`: `pack` as `f.pick` over the view `design.packs` with its colours (`swatches`), `mode` as a choice. The change shows at once, as today.
- **Q60.164 Meeting hours.** `settings` on `schedule` for rules, zone and week; calendars as a `list` of `schedule.calendars` with *Connect* (redirect), *Choose*, *Disconnect*; the outside booking service as a `summary` with its two operations; who is bound as today.
- **Q60.165 Currencies.** Views `money.currencies` and `money.handRates` (paged); operations `money.setCurrencies`, `money.setRate`, `money.removeRate`; a rate typed with comma or point is read as today.
- **Q60.166 Legal entities.** View `legalEntities.all`; operations `.save`, `.archive`, `.makeDefault`; `legalEntities.applyPack` with a `preview` view that says what the country pack will add; numbers of the company keep their checks.
- **Q60.167 Attack cases.** `viewCases` per view; the comparison of Q60.49 per operation; a bound value written without the grant or with an old version.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KB1 | six addresses fewer to convert | `node tools/checks/blocks-first.mjs --count` |
| KB7 same as before | the suites pass before and after | `pnpm test:e2e e2e/navigation.spec.ts e2e/design-pickers.spec.ts e2e/money-settings.spec.ts e2e/device` |
| Values unchanged | 500 random documents of `design`: shown and saved without a change gives the same document | `pnpm test packages/settings-registry/test/bound.test.ts` |
| KB3, K6 | 0 leaks, 100 %, not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Every settings page draws its fields the same way, each with its help and its error beside it. Addresses and rights are the same.

## Frozen clauses changed

None.

## Out of scope

Tax, numbering and period settings (`TUI11`); sign-in policy and networks (`TUI02`, `TUI03`); offline settings (`TUI24`).

## Decisions taken by default

- A bound form is saved as a whole with one *Save*; registry values one by one.
- The preview of a design stays the app itself: the change is seen on the page.
- A missing function of a block becomes a general setting (rung 2) in the same step.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TBLK9S01 | What the pages do today | test | the list per twin; missing browser cases, one short path for the hours of meetings. The suites | opus, high | opus, high | Q60.160 |
| TBLK9S02 | Navigation and device | build | `navigation.json`, `device.json`, the operation, twins gone. `pnpm test:e2e e2e/navigation.spec.ts e2e/device` | sonnet, medium | opus, high | Q60.161, Q60.162 |
| TBLK9S03 | Design | build | the bound module, `design.packs`, `design.json`, twin gone. `pnpm test:e2e e2e/design-pickers.spec.ts` | opus, high | opus, high | Q60.163 |
| TBLK9S04 | Meeting hours: rules and week | build | first half of `scheduling.json`. `pnpm test packages/blocks/test/settings`, the path of S01 | opus, high | opus, high | Q60.164 |
| TBLK9S05 | Meeting hours: calendars and booking service | build | views, operations, second half, twins gone. `pnpm test packages/server/test/schedule`, the path of S01 | opus, high | opus, high (rights) | Q60.164, Q60.167 |
| TBLK9S06 | Currencies | build | views, operations, `currencies.json`, twins gone. `pnpm test:e2e e2e/money-settings.spec.ts` | opus, high | opus, high (money) | Q60.165, Q60.167 |
| TBLK9S07 | Legal entities: data | build | view, operations, preview of a pack. `pnpm test packages/server/test/money`, `pnpm kpi:k1 --gate` | opus, high | opus, high (rights) | Q60.166, Q60.167 |
| TBLK9S08 | Legal entities: page | build | `entities.json`, twins gone. `pnpm test:e2e e2e/money-settings.spec.ts` | opus, high | opus, high | Q60.166 |
| TBLK9S09 | Break it | harden | an agent that did not see the work, with the list of S01: two admins, an old version, numbers in every notation, a time zone with a change of clocks, phone, `ar-XB`, keyboard alone. The suites, `pnpm test:a11y` | opus, high | opus, high | all |
| TBLK9S10 | Integration | integrate | `pnpm verify`, the suites, `pnpm test:a11y` | opus, medium | opus, high | all |
| TBLK9S11 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict` | sonnet, medium | none | all |
| TBLK9S12 | Documents | docs | `docs/SETTINGS.md` by `pnpm settings:docs`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | sonnet, medium | sonnet, medium | all |

Order: S01; S02, S03 beside S04, S05; S06; S07, S08; S09 to S12.
