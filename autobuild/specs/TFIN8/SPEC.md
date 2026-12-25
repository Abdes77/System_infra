# Spec of track TFIN8: orders to the maker, with milestones the customer can follow

Part 53 (`docs/design/part-53.md`; read D7, D10, D30, D33, 3.1, 4.0, 4.5, 5 and 10.3). Signed terms become one order to the maker, the maker's news reaches the right order, and the customer sees the state in the portal without any margin or internal note. Needs: TFIN4 (configurations), TFIN2 (the shared supplier code), TSAL4 (signed terms), T17O (purchase orders), T20B (portal roles), TIP1, TIP2, TIP8, TIP14 (the purpose `maker`, `orderUnit`, the module and its portal role, the panel). Migration 5339 is kept for this track; none is planned. Feature keys `orders.incoming`, `connectors.maker_demo`. Branch `claude/final-build-tfin8`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Nothing may stop a hosted app from starting when a variable is missing. Screens are part of the track (design, section "Screens"). The numbers in this spec were computed by a script on 23 December 2026 and become tests; a legal detail is checked against its official source in the step that names it, and stays off if it cannot be checked.

## Where the track starts

- Purchase orders: `rt_purchase_order`, `rt_purchase_order_line` (`docs/design/part-17.md` 3.1). A draft is a normal record create; `placeOrder` makes it final and only a person calls it. Changing a placed order is out of scope there.
- Portal roles: `audience: 'portal'`, rules with `via` and `user.portalRecord`, hidden fields (`docs/design/part-20.md` 2.13, 2.14). A portal role may be allowed `create`.
- `packages/server/src/sale-suppliers/` (TFIN2): route, event store, reading job, the stop for all.
- `unique` on one field is enforced by the record store (`tenant.record_unique_keys`).
- Part 48: `orderUnit` makes a unit that is ours and on its way; `unit.received` with `how: 'arrival'` says that it came. A module role `for: 'portal'` names only types of its own module and has a condition on every rule (`portal_rule_open`).
- Configurations (TFIN4) with costs apart from prices.

## Reuse

Record types, purchase orders, portal, files, notices, the supplier code. No package is needed.

## Requirements

- **Q53.70 Two record types** in the module `sale_money`: `incoming_order`, `incoming_update`, with the fields of design 4.5; `source_key` is unique; `unit` stands under `when` for the module `unit`. The rules of both types for the module's roles, and the role `sale_money_incoming_customer` (`for: 'portal'`, `audience: 'portal'`): reading an order when `customer = user.portalRecord`, an update through such an order and when `audience = customer`, creating a message on such an order; the fields of Q53.73 hidden. No role set names it.
- **Q53.71 From signed terms to one order.** `incoming.create` `{ saleId, configurationId?, commandId }`: refuses `terms_not_signed` (port `agreement`: `signedOn` of part 52's `saleFacts`); makes one draft purchase order with the configuration's lines and costs, and one `incoming_order` with the customer, sale and unit. The `incoming_order` with its unique `source_key` is made first, so a second call, two at once, or a killed one gives the same order (11.09). A sale with several goods gives one order per line.
- **Q53.72 Milestones** `ordered`, `confirmed`, `in_production`, `shipped`, `arrived`, `ready`, `delivered`, `invoiced`, `serviced`; the pack may hide some (`hiddenMilestones` of the section `financing`), a company renames them. The current one is the furthest reached. A step back (a delay) is allowed with a reason and kept in the list. `ordered` is set by the event `purchasing.order.placed`; `arrived` by `purchasing.receipt.posted` or `unit.received` with `how: 'arrival'`, whichever comes first; `invoiced` by `invoicing.document.posted` of the sale's invoice.
- **Q53.73 What the customer sees** (11.09): the goods, options, milestones with days, expected day, messages and documents marked for them. Not: purchase order, the unit's record, costs, margin, discount from the maker, maker's reference, internal note, internal updates. A test looks for each of these values in every portal answer, page and file list.
- **Q53.74 The maker's news** (21.09) finds its order by the connection and the maker's reference and changes only that order. News without a match, or for a reference that stands on two orders, changes nothing and makes a notice for the people who may update incoming orders.
- **Q53.75 Internal stays internal.** An update has audience `internal` unless a person, or the connection's mapping of milestones, says `customer`. A free text from the maker is never shown to the customer without a person's yes.
- **Q53.76 Messages.** The customer writes in the portal: an `incoming_update` of kind `message`, audience `customer`, only on an own order. Staff get a notice; staff answers go the same way.
- **Q53.77 Placing** stays a person's act in T17O. Cancelling the sale tells the people involved; it never cancels the purchase order by itself.
- **Q53.78 Screens.** Staff: orders by milestone and expected day, late ones first; an update with the choice who sees it (preset: internal); link the maker's reference. Customer, in the portal: a line of milestones with days, messages, documents, write a message; nothing of Q53.73. Made for the phone first. The incoming orders of a sale also stand on it as the panel `incoming_orders`.
- **Q53.79 The unit on its way.** `incoming.makeUnit` `{ id, classKey, profile?, identifiers?, commandId }` (design 4.5) makes the unit once with `orderUnit`: ours, not received, the day the purchase order was placed, key `incoming:<id>`, and writes it on the incoming order. Refused: `order_not_placed`, `unit_present`, `no_units` in a workspace without the module `unit`. Twenty calls at once and kills give one unit; a known identifier that another unit has gives part 48's answer and changes nothing. No cost is written. After the arrival it is the same unit, in stock.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Orders per signed line, with 20 calls at once and kills | exactly 1 | `pnpm test packages/server/test/incoming/create.test.ts` |
| KFN3 hidden values in the portal | 0 found | `pnpm test packages/server/test/incoming/portal.test.ts` |
| Maker's news, 1,000 in random order, each up to 3 times | every order right, none changed by another's news | `pnpm test packages/server/test/incoming/news.test.ts` |
| Stop with the key `incoming` | no call and no write 10 s after it | `pnpm test packages/server/test/incoming` |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: the keys are off and the role is given to nobody.

## Independent review

S09, on **Fable at high effort** (`COORDINATION.md` section 13, point 1): the rights decide what a customer sees.

## Frozen clauses changed

`packages/blocks/src/contract.ts`: the optional member `incoming`, with a `- CONTRACT` line. If T20B's built form needs a new clause for a create with a condition, it is recorded with a `- CONTRACT` line.

## Out of scope

A real maker's interface (a later step per contract); changing a placed order; transport booking; e-mails for each milestone (a workflow on `incoming_update` does that).

## Decisions taken by default

- No table of its own: both types are ordinary records, so rights, history and lists are those of the platform.
- The customer sees days, not hours.
- News is asked for by the reading job; the call back is only a hint.

## What this track uses of part 48

The purpose `maker` of the section `suppliers` (TIP1), `orderUnit`, `lockIdentifiers`, `unitType` and the event `unit.received` (TIP2), the module `sale_money`, to which this track adds two types, their rules, two pages and the portal role (TIP8), the panel on the sale (TIP14); `hiddenMilestones` through `ports/pack.ts` (TFIN1; connected by TFIN2), by the class of the order's unit. Without units the field and `incoming.makeUnit` are absent and everything else works. No track of parts 49 to 57 starts before TIP2 and TIP8 are in `main` or in the lane as code.

## Screens

Look: `autobuild/designs/vanyre/` (`BRIEF.md`, `mockups/`). States, the phone and the rule for new blocks: section "Screens" of the design. Texts from the catalog with the pack's words (`$t(words:<word>.<form>)`), `start/end`, design tokens, data only through the hooks of `@erp/blocks`; a hidden field never appears. One short browser path per group and its page in `pnpm test:a11y`; every other case is a component test. The time limit of the browser suite is never raised.

| Screen | Procedures | Step |
| --- | --- | --- |
| Incoming orders, for staff | `records.*`, `incoming.create`, `incoming.link`, `incoming.makeUnit` | S07 |
| My order, in the portal | `portal.records.*` | S08 |

## Step outline

Models by section 13: Sonnet at medium for a step in one package with its tests named; Opus at high for a step across packages, on the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable. Order: S01; S02 and S03; S04; S05; S06; S07; S08; S09; S10.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TFIN8S01 | Types and the portal role | build | Types, rules and portal role in the module, matrix rows, a role with an open rule refused. `pnpm kpi:k2 --gate`, `pnpm test packages/server/test/incoming` | opus, high | opus, high | Q53.70 |
| TFIN8S02 | One order from signed terms, and its unit | build | Q53.71 with ports `orders`, `agreement`, `sale`; `incoming.makeUnit` with port `unit`. `create.test.ts` | opus, high | opus, high | Q53.71, Q53.77, Q53.79 |
| TFIN8S03 | Milestones | build | Furthest reached, step back, the four platform events, hidden milestones. The same suite | sonnet, medium | opus, high | Q53.72 |
| TFIN8S04 | The maker's news | build | Stand-in `maker_demo`, matching, no match. `news.test.ts` | opus, high | opus, high | Q53.74, Q53.75 |
| TFIN8S05 | Messages and documents | build | Portal create with condition, notices. `portal.test.ts` | sonnet, medium | opus, high | Q53.76 |
| TFIN8S06 | Hidden from the customer | test | KFN3 and attack cases 1, 5. `portal.test.ts`, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q53.73 |
| TFIN8S07 | Screen: incoming orders | build | List, board, calendar and page as objects of the module; block `incoming.actions` with "make the unit", and its panel. One path in `e2e/incoming.spec.ts`, component tests for every state, `pnpm test:a11y` | opus, high | opus, high | Q53.78, Q53.72, Q53.79 |
| TFIN8S08 | Screen: my order in the portal | build | Page of the portal role, part `steps` for milestones. Component tests, the hidden values of Q53.73 looked for in the page, `pnpm test:a11y` | opus, high | opus, high | Q53.78, Q53.73 |
| TFIN8S09 | Independent review | review | What a customer, another customer and a public link can reach; findings repaired with a case each. `node tools/checks/findings.mjs --closed TFIN8S09` | opus, high | **fable, high** | all |
| TFIN8S10 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `docs/HOWTO.md` ("Add a maker") | sonnet, medium | sonnet, medium | all |
