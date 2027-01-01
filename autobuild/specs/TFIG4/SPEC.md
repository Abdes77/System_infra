# Spec of track TFIG4: exceptions and advice with evidence

Part 57, figures and advice (`docs/design/part-57.md`; read D12, D14, 3.1 (5760), 4.2, 4.7, 5). Six fixed rules point at old stock, prices to review, thin margins, cost overruns, unbilled work and purchasing gaps. Each item shows its facts, how fresh they are, and the records; a person decides.
Inventory row: exceptions and advice (17.08). The public statistic, which the first cut had here, is TFIG9.
Needs: TFIG2 (sales and outcome), TFIG7 (stock, limits), TFIG3 (unbilled work), TIP2 and TIP3 (the unit's fields the rules filter by). Wanted, not needed: TUI08 (the settings form of every module, step 9), where the limits are edited; until then `settings.module.*` and the assistant. Migration 5760; numbers 5760 to 5769 are this track's. Step ids `TFIG4S01` and on. Branch `claude/final-build-tfig4`. Feature key `figures.advice`, off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** No track of parts 49 to 57 starts before TIP2 and TIP8 of part 48 are in `main` or in the lane as code. The rules `thin_margin` and `unbilled_work`, the registry and the decisions need nothing of part 48.

## Where the track starts

- The figures, ports and settings of TFIG2, TFIG3, TFIG6 and TFIG7 in `packages/server/src/figures/`. `defineFigureSource` (TFIG1) says what is incomplete.
- From TFIG6 also `defineFigure`, `actionPolicy`-based rights and the blocks' hooks pattern. `store.allows(typeId, 'advice_decide')` for the named action; an absent key means nobody.
- `store.list` with a filter and an indexed order; `store.totals` without grouping stops counting at 10,000 unless asked by the server for an exact count.
- `store.getMany` and `store.allows(typeId, 'update', recordId)` judge a record for the caller. Writes through `commitChange`.
- TBUY2 (`docs/design/part-49.md`, section 10) gives `marketValueOf(ctx, unitIds)`, at most 50 units a call: the last saved valuation with day and source, or `price_hidden` when a sale behind it is hidden from the reader; and `demandOf(ctx, filter, period)`: units on sale at the end of the period (also those not here yet), sold, days of supply. Both are wanted, not needed: they are reached through `ports/market.ts` and may not exist yet.

## Reuse

The record store runs every rule as a filter. New: the registry of rules and one table for decisions. A rule engine package was considered (`json-rules-engine` and the like): six filters in the store's own language need none, and it would read records past the store.

## Requirements

- **Q57.85 A rule.** `defineAdviceRule({ key, feature, needs, params, find })` in `packages/server/src/figures/advice/rules.ts`. `find(f, params, { limit, subject? })` returns `{ items: { typeId, subject, recordId (null for a kind), level (1 to 10), money?, facts: { labelKey, value }[], evidence: { typeId, recordId }[], sourceAt, situationOn? }[], total }`; with `subject` it answers for that one item. The `subject` of a record is its id; that of a kind stands in Q57.86. Everything is read only through `f.store` and the ports. A check refuses a rule without a catalog sentence, without a setting for each parameter, or that names a user field in `needs`.
- **Q57.86 The six rules.** `old_stock`: units **in stock** (Q57.50) for longer than the last age limit of Q57.52 for their class, by the age of Q57.50 (later of bought and received); not those in the state `sold`, which only wait for their buyer, and not those that `figures.not_for_sale` names; level by the days over it; the situation begins on the day the limit was passed, so a unit that left and came back starts again. A unit on its way is never old stock. `price_review`: a unit in the state `for_sale`, here or still on its way, whose `asked_price_changed_on` is more than `figures.price_review_days` (60) ago; when TBUY2 gives a market value, the 500 units with the oldest prices are also compared with it (`figures.price_over_market`, 500 basis points), and the answer says that only these were. That is ten calls of 50, inside the target of 1,000 ms. A unit without a valuation, or with `price_hidden`, is judged by the date only; both look the same, so neither the item nor the answer shows that there is a hidden sale. A value in another currency than the asked price is converted at today's rate; without one, by date only. `thin_margin`: won sales of the last 30 days with `marginShare` under `figures.margin_floor` (no default: rule off until set). `cost_overrun`: units in stock, or disposed of in the last 30 days, with `cost_over` above `figures.overrun_limit` (no default; a list with one amount per currency). Each unit is compared in its own currency, one read per currency: with limits of 5,000 SEK and 500 EUR an overrun of 600 EUR is an item and one of 600 SEK is not; a currency without a limit has no item, and a note says so; `cost_over` is the total less **all** expected costs and empty while nothing is expected, so an overrun in one kind shows here only when the whole is over, and earlier in the outcome of the unit (Q57.42). `unbilled_work`: work done and not billed for more than `figures.unbilled_days` (3). `purchasing_gap`: kinds with days of supply (Q57.55) under `figures.supply_floor` (30) and at least 3 sold in the last 90 days, unless all our own unsold units of the kind, here or on their way, together reach the floor. Units not for selling count nowhere.
  Levels, at most 10: old stock 1 + whole tens of days over the limit; price review the higher of 1 + whole thirties of days over and, against the market value, the whole multiples of the limit (at least 1, because only prices above it count); thin margin 1 + whole percentage points under the floor; overrun whole multiples of the limit; unbilled work 1 + whole threes of days over; purchasing gap 1 + whole threes of days under the floor.
  An item of `purchasing_gap` is a kind, not a record: it has no `recordId`, and its evidence is the last three units sold of that kind. Its `subject` is `<field key>:<value>`: the option's id, or the id of the record referred to; for a text field such as `model` the SHA-256 of the value in place of the value, because the table of decisions holds no record data. `decide` finds the kind again among the candidates of the caller. It depends on whose stock one sees, so a decision on it always counts for the decider alone and ends after 90 days.
  Its candidates come from one total (Q57.55). With `demandOf` present, each shown item (at most 50) takes its days of supply from there, so that buyer and advice show the same number, and says "on sale" in place of "in stock". The two are different measures (Q57.55): `demandOf` already holds units on their way that are `for_sale`. So these are not added again; only own unsold units that are **not** on sale are added, as the fact "being prepared or on their way", and with them at the floor there is no item.
  Tests, floor 30, nine sold in 90 days, each with and without `demandOf`: two here and on sale: item, 20 days both ways. A third on its way and not advertised: no item. A third on its way and advertised: `demandOf` says 30, no item, never 40. Six in preparation and one on sale: `demandOf` says 10, with the six 70, no item. One on sale and one in preparation: item, 10 days on sale or 20 in stock. Design 49, 13.4: 6 here and on sale, 9 sold in 45 days: 30.0 both ways.
- **Q57.87 Threshold in force at once.** After a changed setting the next `figures.advice.list` uses it; numbers and lists agree. Nothing is computed ahead.
- **Q57.88 Evidence.** Each item links to at least one record the reader may open; opening it shows the facts named. A test opens every evidence id of a seeded company as the same reader.
- **Q57.89 Freshness.** Each item has `readAt` and `sourceAt` (when the youngest fact was last changed or imported), and the notes of `defineFigureSource` for its types. The sentence says "price last changed on ...", not "recently", and speaks the industry's words (`$t(words:…)`).
- **Q57.90 Order.** Each rule reads in the order of its own field (thinnest margin first, largest overrun first, per currency; old stock level by level from 10 down with `agedAtLeast`, because its age needs two fields; `cost_over` has no index, so its candidates are first narrowed by those on `holding` and `received_on`, and on `disposed_on`), which is the order of its level (a price found only by the market value comes after those found by date); within a level of the shown page by money at stake when the reader may see it (compared at today's rate; without a rate last). At most 500 candidates are read per rule to skip decided ones; at most 50 items are shown, with the total, or "more than 10,000". A rule that needs a hidden field is absent, with no trace that it exists for others; a hidden amount is never read as zero.
- **Q57.91 A person decides.** An item names what can be done (`open_page`, or a procedure with its input filled in, such as `units.price.set`). `figures.advice.*` never calls it. Test: a hash of all record tables before and after listing and deciding differs only by the decision.
- **Q57.92 Deciding.** `figures.advice.decide`: `dismissed`, `snoozed` with a date at most 180 days ahead, `done`, with a reason from a fixed list. The input names the item by `rule`, `typeId` and the `subject` the list gave. It has no level; it has `expectedVersion`, the version of the decision the person saw, or `null` when they saw none. The server runs the rule for that one item with the caller's rights; a rule absent for the caller, a record they cannot read or that is no item now: `NOT_FOUND`, the same for all. The level and the day the situation began are the ones worked out. The decision counts for everybody when the caller holds the named action `advice_decide` on the type, else for the caller alone; the answer says which. An `expectedVersion` that is not the present one gives `CONFLICT` with the present decision: so of two at once the second is asked again, and a holder who changes a decision a day later is not. `figures.advice.list` gives each decision's version. `figures.advice.list({ decided: true })` gives the decided items the caller may read and the rule of which they may see, with who, when, why and for whom.
- **Q57.93 No repeating.** An item with a decision that counts for the reader is left out until its level is higher than `seen_level`, `until` has passed, 400 days are over, or its situation began after the one decided on. `done` counts like dismissed. Tests: old stock dismissed at level 3 stays away for 9 days at level 3 and returns on the day it becomes 4; a price review dismissed at level 3, then a new price, returns after 60 quiet days at level 1; a seller dismisses the thin margin of their own sale and the manager still sees it.
- **Q57.95 Screen: advice.** Block `figures.advice` on the page "Advice" of design 4.7: items by rule with facts, age of the facts and notes; open the record; do the offered step; dismiss, remind later, done, with a reason; the switch "decided". After a decision it says whether it counts for everybody or only for oneself. The limits are edited on the settings form of every module (TUI08).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Rules right | the six rules find exactly the planted records in both example companies, 0 others | `pnpm test packages/server/test/figures/advice.test.ts` |
| Repeats | 0 repeated items over 60 simulated days | `pnpm test packages/server/test/figures/advice-repeat.test.ts` |
| `figures.advice.list` with 100,000 units and 1,000,000 sales | p95 at most 1,000 ms | the first test, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on; then the page "Advice", where the module `figures` is.

## Independent review

Step S10, on Fable at high effort, for sections 5.1 (cases 1, 5, 7) and the row "advice" of 5.2 only; the rest on Opus. Questions: does a missing rule, a total, an answer of `decide` or a decision by somebody else reveal a record or a hidden field? Can the person an item is about make it disappear for others?

## Frozen clauses changed

None. The clause of TFIG6 covers it.

## Out of scope

Advice about persons; acting on its own; AI wording (the assistant can explain an item it reads); rules written by a company itself (workflows do that); the market value; a daily message about open items (nobody asked for it; a scheduled report or a workflow can do it).

## Decisions taken by default

- A decision counts for the decider alone, unless they hold `advice_decide`; no role has it until the company's admin gives it. A pack cannot: it holds no right.
- Money limits have no default, because no default fits every company.
- `figures.advice.list` is read by the assistant; `decide` is of its class `write`.

## Screens

Built here, after the API, from the table of design 4.7 (states empty, loading, no right, error, locked; phone). Look: `autobuild/designs/vanyre/`. Existing blocks and tokens first; words from the catalogs and the pack; `start` and `end`; data only through the hooks of `@erp/blocks`; a hidden field or a refused figure leaves no trace. One short browser path in one spec file, the states as component tests, and `pnpm test:a11y`; the suite's limit is not raised.

| Screen | Built of | Procedures | Requirement | Step |
| --- | --- | --- | --- | --- |
| Advice | new block `figures.advice` (boards 13, 26): a list of records has neither facts nor a decision; `templates/modules/figures/objects/advice.json` | `figures.advice.list`, `.decide` | Q57.95 | S09 |

Browser path: `e2e/figures-advice.spec.ts`: a manager opens an item's record, returns, dismisses it with a reason and finds it under "decided".

## Used of part 48

- Through `ports/unit.ts` and `ports/unit-costs.ts`: `holding`, `disposed_on`, `state`, `class` for the filters, the age through `agedAtLeast` and `figures.not_for_sale` through TFIG7's function; `asked_price` and `asked_price_changed_on` for `price_review`; `cost_over` for `cost_overrun`.
- The age limits of the pack come through TFIG7's one function (Q57.52); a pack has no amount for a rule. Words in the sentences.
- The page "Advice" in the layer of the module `figures`, without `when`; the table `advice_decisions` named in its `module.json`.
- A company without units uses `thin_margin` and `unbilled_work`; the other four are absent for it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG4S01 | Table and key | build | 5760, Drizzle, factory, key. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.92 |
| TFIG4S02 | Registry and list | build | `defineAdviceRule`, its check, `figures.advice.list`, order. `advice.test.ts`, the check's self-test | opus, high | opus, high | Q57.85, Q57.90 |
| TFIG4S03 | Margin and overrun | build | Two rules with sentences and settings, two currencies. `advice.test.ts` | sonnet, medium | opus, high | Q57.86 |
| TFIG4S04 | Old stock and prices | build | Two rules, with units on their way, returned, on consignment, sold and still here, for rent, stored here before we bought them; market value through a port, also `price_hidden`. `advice.test.ts` | opus, high | opus, high | Q57.86, Q57.87 |
| TFIG4S05 | Unbilled work and purchasing gap | build | Two rules. `advice.test.ts` | opus, high | opus, high | Q57.86 |
| TFIG4S06 | Deciding and not repeating | build | `decide`, the rule for one item (a record, a kind by option and by text), whom it counts for, two at once, the decided list. `advice-repeat.test.ts` | opus, high | opus, high | Q57.92, Q57.93 |
| TFIG4S07 | Freshness and steps offered | build | Notes, `sourceAt`, actions, the hash test. `advice.test.ts` | sonnet, medium | opus, high | Q57.88, Q57.89, Q57.91 |
| TFIG4S08 | Matrix and attacks | test | Matrix, attack case 5 with its parts, speed. `advice-attacks.test.ts`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q57.90 |
| TFIG4S09 | Screen: advice | build | Block, page and menu item in the module's layer (key added to `features`, the table to `tables`), component tests. `pnpm test packages/blocks/test/figures-advice`, `pnpm check`, `pnpm test:e2e e2e/figures-advice.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q57.95 |
| TFIG4S10 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG4S10` | opus, high | **fable, high** for 5.1 and 5.2, else opus, high | all |
| TFIG4S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md` | sonnet, medium | sonnet, medium | all |

Order: S01 and S02 are independent; S03, S04 and S05 after S02; S06 after S01 and S02; S07 after S03 to S05; S08 after S06 and S07; S09 after S07; S10; S11.
