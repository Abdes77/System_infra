# The owner's plan of 23 December 2026: industry packs and the modules for companies that sell or service units

The owner gave two documents about what car dealerships need and asked for a build plan for the features the platform does not already have, built for every kind of company, with modules that adapt to a chosen industry ("a car becomes a boat"). His messages are in `autobuild/OWNER_WORDS.md` (messages 25 and 26); what they mean for the product is `docs/REQUIREMENTS.md` section 24; his decisions are the `- OWNER (23 December 2026` lines of `docs/DECISIONS.md`. It adds to `docs/plan/OWNER_PLAN_2026-12-22.md` and changes nothing in it.

## Summary in plain language

Ten parts are added. The first one makes the platform adapt to an industry: a pack of words, fields and process steps, and a neutral "unit" that is a car in one company and a boat in another. The other nine are the work around a unit: buying it, preparing it, showing it, selling it, financing it, servicing it, renting or storing it, offering it to other companies, and the figures. Nothing is built twice: of 208 features in the documents, 20 exist, 31 were already planned, 57 are extended and 100 are new.

## The source

`docs/research/dealership/`: `comparison.md` and `inventory.md`, made from the owner's two documents (the documents themselves are not kept in this public repository).

- **The build report is the base**: 24 modules and 217 numbered requirements, each with a check that says when it is done, with dependencies. Track names carry its ids, for example "(B: INV-03)".
- **The features document** is kept for concrete values (periods, amounts, steps) and its marks of what is optional.
- What the build report says the platform already has was written without the code. `inventory.md` is what counts: every feature with its status read from code, specs and designs, and the track it is in.

## The parts

Steps are a first cut; the chain that designs a part corrects them. The six parts of 22 December grew by about half when they were designed.

| Part | Name | Home chain | Tracks | Steps | Weeks of one account |
| --- | --- | --- | --- | --- | --- |
| 48 | Industry packs and the unit record | A | 14 | 174 | 0.52 |
| 49 | Buying and intake | C | 6 | 83 | 0.25 |
| 50 | Inspection and preparation | D | 7 | 97 | 0.29 |
| 51 | Pictures and listings | D | 7 | 79 | 0.24 |
| 52 | Sales and agreements | A | 21 | 242 | 0.73 |
| 53 | Financing and money around a sale | C | 14 | 164 | 0.49 |
| 54 | Service, work orders and staff time | D | 11 | 146 | 0.44 |
| 55 | Rental and storage | C | 7 | 101 | 0.30 |
| 56 | Showroom, customer portal, marketplace and auctions between companies | A | 18 | 232 | 0.69 |
| 57 | Figures and advice | C | 9 | 106 | 0.32 |

Together 1,424 steps, 4.3 weeks of one account's usage (16 more since the adversarial readings of 25 December 2026: one in part 56, and they cut ten steps that were too large for one builder: 4 in part 49, 6 in part 53, 5 in part 55). All parts but 51 as designed, their screens included (25 December 2026); part 51 is still the first cut.

## Rules for every design of these parts

1. **Neutral words in code and data**: unit, seller, buyer, listing, work order. An industry's words exist only in its pack. A check refuses a car word outside a pack (the design of part 48 names it).
2. **Part 48 first in design, not in building**: its design fixes the pack format and the unit record, which the other nine read. Their designs may start at once from its first draft; no track of parts 49 to 57 is released before the unit record's interface is in `main` or in the lane.
3. **Extend, do not rebuild**: a feature marked "partly" in the inventory names the package or track it stands on; the plan's first step says what is reused (`autobuild/COORDINATION.md` section 10, point 7).
4. **Between companies** (part 56): off for every company until that company's own admin turns it on in its settings; no industry pack, template, signup link, offer, plan, test, staff member or AI can turn it on; turning it off withdraws all its listings at once; others see only a separate copy of the fields the company published for a listing; no query, search, total, valuation or AI answer ever reads another tenant's records; listings are visible only to companies that also turned it on, and showing them to the public is a second setting, off until the company turns it on (default); the independent review of tenant isolation on Fable before any of it merges (`autobuild/COORDINATION.md` section 13).
5. **Outside suppliers** (registers, price data, marketplaces, lenders, insurers, e-signature, payment and payout, transport): one adapter each, a stand-in in tests, the feature off until its contract and key exist; the contract is owner work in `docs/HUMAN_TODO.md`.
6. **Not built**, decided by the owner: native apps, Swedish at once, dropping the public API, leaving out the platform's own accounting. Not built by the design of part 45: a visual page editor and custom site snippets (a tenant's site is changed by the automation, `docs/REQUIREMENTS.md` section 19).
7. **Where the code lives**: module logic in neutral packages (as `packages/stock`); packs are data beside `packages/country-packs`; an industry's template in `templates/<name>`; nothing in `templates/crm`. A pack's words are language maps.
8. Sections 12 to 15 of `autobuild/COORDINATION.md` hold as for every part: models, context, scale and reliability. Tax follows section 7 of the requirements: no typed rate, the margin scheme in a country pack.
9. Screens: as `docs/REQUIREMENTS.md` section 23 says, until the owner has finished his questions about the screens.

## How these parts start

As `docs/plan/OWNER_PLAN_2026-12-22.md`, "How a new part starts": each part is held on the board until its design is in the lane; the home chain lifts the hold with the number of the owner's order that set it. No part comes first; every free place is filled.

## Added the same day: part 58, posting on a company's channels

`docs/REQUIREMENTS.md` section 25. Home: chain A. First cut: 8 tracks, 80 steps; as designed (`docs/design/part-58.md`): 17 tracks, 196 steps with their screens, about 0.59 weeks of one account (`autobuild/tracks/part-58.json`). It stands on what exists: the sign-ins and adapters of advertising (part 41) for Meta, LinkedIn, TikTok and Google, the inbox channels (part 36) for comments, the knowledge base (part 45), the versions and guards of parts 43 and 44 for the automatic mode, and the kinds of post as data that an industry pack (part 48) can add to. It is used by the company itself, unlike advertising. It starts as the other parts do: held until its design is in the lane.

## Changed on 23 December 2026: the order of starting

The owner set a priority order (order 75 of the board): missing screens, getting customers, AI, industries, money, the rest. It replaces "no part comes first" wherever this page says it; `autobuild/COORDINATION.md` section 12 has the groups. Running tracks finish first; no place stays idle.
