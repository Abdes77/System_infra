# Spec of track TFIG4: exceptions and advice with evidence

Part 57, figures and advice (`docs/design/part-57.md`; read D12, D14, 3.1 (5760), 4.2, 4.4, 5). Six fixed rules point at old stock, prices to review, thin margins, cost overruns, unbilled work and purchasing gaps. Each item shows its facts, how fresh they are, and the records; a person decides.
Inventory row: exceptions and advice (17.08). The public statistic, which the first cut had here, is TFIG9.
Needs: TFIG2 (sales and outcome), TFIG7 (stock, limits), TFIG3 (unbilled work). Migration 5760; numbers 5760 to 5769 are this track's. Step ids `TFIG4S01` and on. Branch `claude/final-build-tfig4`. Feature key `figures.advice`, off.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. Step gates run the
step's own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
the catalogs, in every language file there. Words are neutral: unit, sale, seller, buyer, job; no word of one trade outside a test's example pack. Nothing here may stop a hosted
app from starting when a variable is missing. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

**Held.** Like every track of part 57 it is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2 and TIP3) is in `main` or in the lane. The rules `thin_margin` and `unbilled_work`, the registry and the decisions need nothing of part 48.

## Where the track starts

- The figures, ports and settings of TFIG2, TFIG3, TFIG6 and TFIG7 in `packages/server/src/figures/`. `defineFigureSource` (TFIG1) says what is incomplete.
- `store.list` with a filter and an indexed order; `store.totals` without grouping stops counting at 10,000 unless asked by the server for an exact count.
- `store.getMany` and `store.allows(typeId, 'update', recordId)` judge a record for the caller. Writes through `commitChange`.
- `defineNotificationKind`, `notify`, `recipientAccess` for the daily notice.
- TBUY2 (`docs/design/part-49.md`, section 10) gives `marketValueOf(ctx, unitIds)`, the last saved valuation with day and source, and `demandOf(ctx, filter, period)`, stock, sold and days of supply of one profile. Both are wanted, not needed: they are reached through `ports/market.ts` and may not exist yet.

## Reuse

The record store runs every rule as a filter. New: the registry of rules and one table for decisions. A rule engine package was considered (`json-rules-engine` and the like): six filters in the store's own language need none, and it would read records past the store.

## Requirements

- **Q57.85 A rule.** `defineAdviceRule({ key, feature, needs, params, find })` in `packages/server/src/figures/advice/rules.ts`. `find(ctx, params, limit)` returns `{ items: { typeId, recordId, level (1 to 10), money?, facts: { labelKey, value }[], evidence: { typeId, recordId }[], sourceAt }[], total }` read only through `ctx.store` and the ports. A check refuses a rule without a catalog sentence, without a setting for each parameter, or that names a user field in `needs`.
- **Q57.86 The six rules.** `old_stock`: own units older than the last age limit of Q57.52; level by the days over it. `price_review`: a unit for sale whose asked price has not changed for `figures.price_review_days` (60), or stands more than `figures.price_over_market` (500 basis points) above the market value when TBUY2 gives one. `thin_margin`: won sales of the last 30 days with `marginShare` under `figures.margin_floor` (no default: rule off until set). `cost_overrun`: units with `cost_over` above `figures.overrun_limit` (no default). `unbilled_work`: work done and not billed for more than `figures.unbilled_days` (3). `purchasing_gap`: kinds with days of supply (Q57.55) under `figures.supply_floor` (30) and at least 3 sold in the last 90 days.
  Levels, at most 10: old stock 1 + whole tens of days over the limit; price review 1 + whole thirties of days over; thin margin 1 + whole percentage points under the floor; overrun whole multiples of the limit; unbilled work 1 + whole threes of days over; purchasing gap 1 + whole threes of days under the floor.
  An item of `purchasing_gap` is a kind, not a record: its `recordId` is the id of the group value, its evidence the last three units sold of that kind, and deciding on it needs the right to create a unit.
  Its candidates come from one total (Q57.55). With `demandOf` present, each shown item (at most 50) takes its days of supply from there and is dropped when that number is not under the floor, so that buyer and advice show the same number. Test with the numbers of design 49, 13.4: 6 on sale and 9 sold in 45 days is 30.0 days both ways.
- **Q57.87 Threshold in force at once.** After a changed setting the next `figures.advice.list` uses it; numbers and lists agree. Nothing is computed ahead.
- **Q57.88 Evidence.** Each item links to at least one record the reader may open; opening it shows the facts named. A test opens every evidence id of a seeded company as the same reader.
- **Q57.89 Freshness.** Each item has `readAt` and `sourceAt` (when the youngest fact was last changed or imported), and the notes of `defineFigureSource` for its types. The sentence says "price last changed on ...", not "recently".
- **Q57.90 Order.** By level, then money at stake when the reader may see it, then id. At most 50 items per rule and the total. A rule that needs a hidden field is absent, with no trace that it exists for others.
- **Q57.91 A person decides.** An item names what can be done (`open_page`, or a procedure with its input filled in, such as a new asked price). `figures.advice.*` never calls it. Test: a hash of all record tables before and after listing and deciding differs only by the decision.
- **Q57.92 Deciding.** `figures.advice.decide`: `dismissed`, `snoozed` with a date at most 180 days ahead, `done`, with a reason from a fixed list. Needs the update right on the record; else `NOT_FOUND` when unreadable, `FORBIDDEN` when only readable. Two people at once: the second gets `CONFLICT` with the first decision.
- **Q57.93 No repeating.** A decided item is left out until its level is higher than `seen_level` or `until` has passed. `done` counts like dismissed. Test: old stock dismissed at level 3 stays away for 9 days at level 3 and returns on the day it becomes 4.
- **Q57.94 Daily notice.** Kind `figures.advice`, off until a person turns it on. Job `advice.daily` at 06:00 to 07:00 in the entity's zone, once a day per person (unique by date), at most 50 persons per workspace, worked out with each person's own access. It says how many undecided items there are per rule, never a record's name, and is not sent when there are none. It also removes decisions whose record has been gone for 90 days.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Rules right | the six rules find exactly the planted records in both example companies, 0 others | `pnpm test packages/server/test/figures/advice.test.ts` |
| Repeats | 0 repeated items over 60 simulated days | `pnpm test packages/server/test/figures/advice-repeat.test.ts` |
| `figures.advice.list` with 100,000 units and 1,000,000 sales | p95 at most 1,000 ms | the first test, printed |
| Part 57 end to end | a branch manager gets from a missed target to its sales; group management compares two branches; the manager cannot read the other branch | `pnpm test packages/server/test/figures/part-57.test.ts` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with this track's cases of design 5.2 | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6, request path and shell bundle | within noise of `autobuild/kpi.json` at the start; the shell grows by 0 bytes | `pnpm kpi:k6` |

## What changes for people using the app

Nothing until the key is on. The notice is off for each person until they turn it on.

## Independent review

Step S10, on Fable at high effort, for sections 5.1 (cases 1, 5, 7) and the row "advice" of 5.2 only; the rest on Opus. Question: does a missing rule, a total, a decision by somebody else or the notice reveal a record or a hidden field?

## Frozen clauses changed

None. The clause of TFIG6 covers it.

## Out of scope

Advice about persons; acting on its own; AI wording (the assistant can explain an item it reads); rules written by a company itself (workflows do that); the market value.

## Decisions taken by default

- The default limits are written as one definition, so that part 44's `registerAutomation` (TSI1) can take them; registered in S02 when it is in `main`, else a line in `docs/HOWTO.md`'s list for part 44.
- A decision counts for everybody who can see the item.
- Money limits have no default, because no default fits every company.
- `figures.advice.list` is read by the assistant; `decide` is of its class `write`.

## Screens for later

None is built here (`docs/REQUIREMENTS.md` section 23).

| What the screen must do | Procedures |
| --- | --- |
| Items by rule with facts and freshness; open the record; do the proposed step | `figures.advice.list` |
| Dismiss, remind later, done, with a reason | `figures.advice.decide` |
| Set the limits with the number of items they would give | `settings.module.*`, `figures.advice.list` |

## Assumptions about part 48 used here

- A48-1 to A48-4 through `ports/unit.ts` and `ports/unit-costs.ts`; the asked price with its history for `price_review`; `cost_over` (A48-57-2) for `cost_overrun`.
- A48-5: defaults for limits; A48-6: the words in the sentences.
- A company without units uses `thin_margin` and `unbilled_work`; the other four are absent for it.

## Step outline

Models by section 13 of `autobuild/COORDINATION.md`: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on the database or on
concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIG4S01 | Table and key | build | 5760, Drizzle, factory, key. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q57.92 |
| TFIG4S02 | Registry and list | build | `defineAdviceRule`, its check, `figures.advice.list`, order. `advice.test.ts`, the check's self-test | opus, high | opus, high | Q57.85, Q57.90 |
| TFIG4S03 | Margin and overrun | build | Two rules with sentences and settings. `advice.test.ts` | sonnet, medium | opus, high | Q57.86 |
| TFIG4S04 | Old stock and prices | build | Two rules; market value through a port. `advice.test.ts` | opus, high | opus, high | Q57.86, Q57.87 |
| TFIG4S05 | Unbilled work and purchasing gap | build | Two rules. `advice.test.ts` | opus, high | opus, high | Q57.86 |
| TFIG4S06 | Deciding and not repeating | build | `decide`, levels, two at once. `advice-repeat.test.ts` | opus, high | opus, high | Q57.92, Q57.93 |
| TFIG4S07 | Freshness and steps offered | build | Notes, `sourceAt`, actions, the hash test. `advice.test.ts` | sonnet, medium | opus, high | Q57.88, Q57.89, Q57.91 |
| TFIG4S08 | Daily notice | build | `advice.daily`, once per person and day, killed and run twice. `advice-daily.test.ts` | opus, high | opus, high | Q57.94 |
| TFIG4S09 | The part end to end, matrix | test | `part-57.test.ts`, matrix, attack cases. `pnpm kpi:k2 --gate` | opus, high | opus, high | Q57.90 |
| TFIG4S10 | Independent review | review | Findings repaired. `node tools/checks/findings.mjs --closed TFIG4S10` | opus, high | **fable, high** for 5.1 and 5.2, else opus, high | all |
| TFIG4S11 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 compared; `docs/ARCHITECTURE.md` (section 10 names each procedure), `docs/HOWTO.md`, `docs/THREAT_MODEL.md`, `docs/RUNBOOK.md`, `docs/DECISIONS.md`, `autobuild/UI_DEFERRED.md` | sonnet, medium | sonnet, medium | all |

Order: S01 and S02 are independent; S03, S04 and S05 after S02; S06 after S01 and S02; S07 after S03 to S05; S08 after S06; S09; S10; S11.
