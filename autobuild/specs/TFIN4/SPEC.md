# Spec of track TFIN4: price lists and the configurator

Part 53 (`docs/design/part-53.md`; read D6, D12, section 3 (TFIN4), 3.1, 4.0, 4.4 and 10.3). Makers' price lists with versions, and a configurator that refuses options that do not fit together. A company needs no units for it: an installer configures a heat pump in the same way. Needs: TFIN1 (the module `sale_money`, the word `maker`), TSAL2 (only step S08), TBUY6 (the stop, key `configurator`), TIP1, TIP3, TIP8, TIP14 (the words, who sees costs, the module, the panel). Migrations 5325 to 5334. Feature key `configurator.core`. Branch `claude/final-build-tfin4`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Products (`product`, T15I) have one price and no options. Nothing in the code knows option rules.
- Pure package pattern: `packages/stock`. Files: `packages/server/src/files/`; `csv-parse` 7.0.3 (MIT) is in the catalog of `pnpm-workspace.yaml`; `read-excel-file` 9 (MIT) comes with `packages/intake-files` (TIMPR), else this track adds it to the catalog and to `THIRD_PARTY.md` if a file is copied.
- Large imports in slices: `packages/server/src/imports/` as the pattern of a cursor in an own row.

## Reuse

`csv-parse`, `read-excel-file`, files, jobs. Looked at on npm on 23 December 2026: `@gorules/zen-engine` 2.1.12 (MIT) is a native rules engine for the server, too large for four rule forms and not made for the browser as we need it; `@spartacus/product-configurator` (Apache-2.0) is the screen of another shop system. The rules are about 250 lines of our own.

## Requirements

- **Q53.60 Lists and versions.** Tables 5325 to 5328. A published version cannot be changed. `valid_from` decides which version a **new** configuration gets on a day; two versions of one list never overlap.
- **Q53.61 Import.** `configurator.lists.importStart` `{ priceListId, fileId, columns, validFrom, commandId }`; job `configurator.import` in slices of 1,000 rows with its cursor, so a kill loses at most one slice; at most 50,000 rows and 5,000 rules. The answer lists rows it could not read; the version stays `draft` until a person publishes it.
- **Q53.62 A new price touches new offers only.** Publishing a version changes no saved configuration, no draft and no sent offer (11.07). `configurator.reprice` makes a new configuration for a draft when a person asks and shows the difference.
- **Q53.63 The rules.** `packages/configurator` (`@erp/configurator`), pure: `requires`, `excludes`, `one_of`, `includes`, and `fits` (which base an option belongs to). `check` names both options and the rule. `complete` adds what is included, at price 0 when the rule says so. `checkList` finds unknown codes, rules that no choice can meet, and circles.
- **Q53.64 Refused early.** An invalid combination cannot be saved, and an offer that holds one cannot be sent: `configurationIssues(ctx, ids)` is what TSAL2 calls before sending (11.08).
- **Q53.65 Price.** `priceOf` adds whole minor units in the list's currency; the list says whether prices hold tax; no tax is computed here.
- **Q53.66 Purchase prices apart.** `price_list_costs` is read only by `configurator.costs` with `canSeeCosts` of the port `unit.ts` (design 4.0): part 48's `canSeeUnitCosts` where there are units, else the right to read supplier bills; no other answer of this group carries a cost.
- **Q53.67 Without a sale.** Lists, configurator and prices work with the feature key alone, in a workspace without units and without offers: `composeStack(['sale_money'])`, no module `unit`.
- **Q53.68 Screens.** Price lists: load a file, match columns, see what was not read and what changed against the version before, publish. Configurator: base, options by group; what does not fit is marked at once with both names and the choices that solve it; price; save, also to an offer, where it stands as the panel `configuration`; reprice with the difference. Purchase prices only with the right to costs. Usable at 390 px and by keyboard.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Rules against a slow reference that tries every combination | 0 differences in 20,000 random lists of up to 12 options | `pnpm test packages/configurator` |
| `check` and `priceOf` with 500 options and 1,000 rules | at most 5 ms at p95 in the browser | the same |
| Import of 50,000 rows, killed 5 times | complete, no row twice, under 5 minutes | `pnpm test packages/server/test/configurator/import.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the key is off.

## Independent review

S11, on Opus at high effort. No money moves and no right changes.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `configurator`, with a `- CONTRACT` line.

## Out of scope

Orders to the maker (TFIN8); reading a price list, or prices directly, from a maker's website or interface; pictures and drawings of a configuration; discounts (the offer has them); option rules with calculations.

## Decisions taken by default

- Rules use option codes only; a rule that needs a number (length, power) is written as options.
- A list has one currency.
- An option that a new version no longer has makes `reprice` answer `option_gone` with its name.

## What this track uses of part 48

The word `maker`, which TFIN1 adds (TIP1), `canSeeUnitCosts` (TIP3), the module `sale_money`, to which this track adds two pages (TIP8), the panel on the offer (TIP14). A configuration becomes a unit in TFIN8. S01 to S03 and S05 to S07 use nothing of it. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Price lists | `configurator.lists.*` | S09 |
| Configurator | `configurator.check`, `.save`, `.reprice` | S10 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01, S02; S03, S04; S05; S06; S07; S08; S09 after S05; S10 after S06; S11; S12.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN4S01 | The rules | build | Q53.63, Q53.65: package and slow reference. `pnpm test packages/configurator`, `pnpm check` | sonnet, medium | opus, high | Q53.63, Q53.65 |
| TFIN4S02 | Checking a list | build | `checkList`: codes, circles, rules that cannot be met. The same suite | opus, high | opus, high | Q53.63 |
| TFIN4S03 | Tables and keys | build | 5325 to 5330, no change of a published version, factories, matrix. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.60, Q53.66 |
| TFIN4S04 | Lists over the API | build | list, get, publish, archive, costs with `canSeeCosts`, with and without units. `pnpm test packages/server/test/configurator` | sonnet, medium | opus, high | Q53.60, Q53.66 |
| TFIN4S05 | Import | build | Q53.61 with kills. `import.test.ts` | opus, high | opus, high | Q53.61 |
| TFIN4S06 | Configurations | build | check, save, reprice, the content hash. The same suite | sonnet, medium | opus, high | Q53.62, Q53.64 |
| TFIN4S07 | A workspace without units | test | An example company with configurable goods, no unit type, no offers. The same suite | sonnet, medium | opus, high | Q53.67 |
| TFIN4S08 | The offer | build | `configurationIssues` in the port of TSAL2 and its use before sending. `pnpm test packages/server/test/configurator/offer.test.ts` | opus, high | opus, high | Q53.62, Q53.64 |
| TFIN4S09 | Screen: price lists | build | Block `configurator.list`, page in the module. Component tests, `pnpm test:a11y` | opus, high | opus, high | Q53.68, Q53.61 |
| TFIN4S10 | Screen: configurator | build | Block `configurator.choose`, rules in the browser through `@erp/configurator`, and its panel. One path in `e2e/configurator.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.68, Q53.64 |
| TFIN4S11 | Independent review | review | Invalid combination sent, sent offer changed, cost seen. `node tools/checks/findings.mjs --closed TFIN4S11` | opus, high | opus, high | all |
| TFIN4S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Load a price list") | sonnet, medium | sonnet, medium | all |
