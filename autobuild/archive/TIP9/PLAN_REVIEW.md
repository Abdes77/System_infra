# Review of the plan of TIP9

24 December 2026. A second reader first compared design part 48, the spec and the consuming parts (70 points); then three critics read the plan. Their findings came as 25 points; each was checked against its source before it was applied. One round.

## Applied

All 25 points. Those that changed a rule:

- **Signatures** (11, 12): S01 writes the constants types come from; `withoutHidden` takes the side table and touches only its members.
- **Identifiers** (13): NFKC once more after the filter, the 64 counted after it. Numbers of the United States that begin with 7 have a compulsory digit too: 7F to 70, while 7A to 7E is New Zealand (Wikibooks, "World Manufacturer Identifier", read today). ISO 10087 has no check digit: clause 4 in the publisher's preview fills all 14 characters, and Article 3 of Regulation (EU) 2017/1 names no digit; both read today.
- **Selling** (14): `saleOnMove` knows `sold_waiting`; `closeSalePeriod` without a period makes the one of one day, with the price.
- **Coming and going** (15 to 18): `received_on` only when it was empty; which moves are a coming in (`comingIn` in S04, so that TIP2 calls the same rule); archiving ends our holding; `internal_sale` judged first; `customer` and `stored` alike.
- **A hold and `back`** (19): the design names no landing state. The plainest one: the last state before the unit was for sale; with none in the history `received` when it is here, else `expected`. So a credit note is never blocked and no unit gets past a hold.
- **Price in another currency** (21): converted before the sale readers are asked, because a tax on the margin compares the price with a purchase in the entity's currency.

Decided while applying them: archiving treats a consigned unit like an own one and empties `received_on` (the design speaks of own units only; else a unit that comes back from `archived` would keep an old day).

## Rejected

None of the 25 points. Of the second reader's 70 proposals these were not taken as proposed:

- E2, `for_sale` to `in_preparation` ends the sale period: design line 266 says that it does not, and is later than Q48.305 of TIP3.
- C15, a customer's unit that never came is `archived`: it is still coming, so `expected`.
- C6, a unit bought while it is here always becomes `received`: `for_sale` and `reserved` stay when the new holding is ours.
- F1, `incomplete` hides the net price: only when the price itself has no rate.
- D1, the member `real`: it is `total`, as the field `cost_total`. C21, `zoneOf`: it is `dayOf`, which needs no zone data in the package.

## Choices on models and gates

- **No Fable** (2): `models` is haiku, sonnet, opus. The ladder takes the strongest listed tier at attempt 4 and one tier up at attempt 3, and section 13 of `autobuild/COORDINATION.md` allows Fable for none of this work. That section wins over "the four tiers" of `autobuild/CHAIN.md`.
- **S04 and S06 on Sonnet, medium** (3): one package, a written spec, tests named. The reviews stay on Opus, high.
- **The stand-in and the suite are two steps** (5): S07a on Sonnet; S07b on Opus, high, by an agent that writes from the design and not from the stand-in's code, because its cases interpret the design and bind TIP2, TIP3 and TIP7.
- **Full verify** (1, 6): every builder runs it once and reports `Verify: exit 0` (COORDINATION section 7); no gate repeats it, S08 included, because it needs longer than the limit of 1,000 s. Reviewers do not repeat it or the browser suites; `pnpm test:e2e` runs once, in the gate of S08.

## Last round: whole lives of a unit

Ten faults were found by walking lives of a unit through the briefs; all ten were right and are in S02, S04, S07a, S07b and S08. No signature, no exported name and nothing in S01 changed. Three things were added while they were applied:

- `closeSalePeriod` with `internal` also finds the period when the unit has gone on to the sister entity already; else it would have made a second sale on the sister's holding.
- `changeUnitHolder` to `null` is no order called off in the state `delivered` either (D19: on its way means not delivered).
- A period that began after the `onDate` of its sale begins on that day, so that it never ends before it begins.

Walked again with the amended text, each with one answer:

| Life | End |
| --- | --- |
| Sold to a sister entity, undone | the state is `received`, held by the sister; `receiveUnit` with `undoesSale` is `internal_sale`, `back` is `not_allowed`: it is given back by a sale the other way |
| Delivered, undone before the holder was changed | `return`, `received`; our holding never ended; `received_on` is the new day, one event; no sale on the unit |
| Bought back, then the first sale undone | `sale_not_last`, whether it had left the house or not; nothing changes |
| Ordered again, called off | `archived`. The customer who had it holds it again and the fields follow our holding before; with costs ours stays, ended, and the fields follow it; with nobody before ours ends and `days_held` is 0 |
| Consigned, bought while for sale, sold, undone | the period of the consigned holding ended `other`, the sale is on the own one. `back` while `sold`: `for_sale` with a new period; after the holder changed `undoesSale`: `return`, `received`; costs and margin on the own holding |

Left on purpose: no step of kind `harden` (a pure package without data, sign-in or permissions). S05 has no step any more: readings are in S03.

## After the plan: readings while the steps were built (25 December 2026)

- A second reading of S01 and S02 (no MUST): `back` from `reserved` to `for_sale` asks the holding, and a test holds the `order` column of `UNIT_MOVES`. Both are repaired in S07a.
- The briefs of S04, S06, S07a and S07b against the code: `sold_waiting` is defined in S07a, a key counts per function, `closeSalePeriod` and `addUnitReading` repeat their first answer, `requiring` has the field's key beside its id, a `unit` case of the suite holds nothing of money, an empty field is `null`, one answer of `arrivalOf` with `undoes`, `receivedOn` of the holding `callOffOrder` opens is `null`. No exported name changed.
- Second readings of S03 (one MUST: quadratic time on a long run of marks) and S04 (no MUST): eleven repairs, each with its test, are the first part of S06's brief, those of S02 included, so S07a starts from repaired rules.
- The full verify gets a limit of two hours in every brief left; a one-hour limit cost S03 and S04 a second run each.
- Second reading of S06 (no MUST): the outlook with an incomplete list, and cases for rules no test holds, are the first part of S07a's brief.
- S07c is new: a reading of the suite from the side of TIP2, TIP3 and TIP7 found two cases a correct server fails and seven wrong servers it lets through. A step of its own, because S08 may not touch the package it accepts.
