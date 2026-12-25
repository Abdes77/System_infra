# Spec of track TRNT1: rental agreements

Part 55, rental and storage (`docs/design/part-55.md`; read "In plain language", D11 to D15, D28, D29, sections 3.2, 4 (E3), 5.2, 5.7, 6, 7, 11). A company rents out a unit: the people, the period, the price, the terms as signed, the start,
an extension, another unit in its place, and the return. The rent is billed by TRNT2's engine. Needs: TSAL1, TSAL4, TRNT2 (which brings TBUY6, TFIN13 and the module `billing`), and of part 48 TIP1, TIP2, TIP8, TIP14. Migrations 5515 to 5529. Step ids `TRNT1S01` and on. Branch `claude/final-build-trnt1`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** No track of parts 49 to 57 starts before TIP2 and TIP8 (part 48) are in `main` or in the lane as code.

## Where the track starts

- Nothing about rental is in the repository. Typed tables: `packages/records/src/model/typed-tables.ts` with `system` columns that the store drops from what people send; system writes: `packages/records/src/store/documents.ts` (T15D).
- TRNT2 has `createBillingAgreement` (we pass `closes: 'source'`: the final bill of TRNT3 closes it), `changeBillingLines`, `setBillingEnd`, `settleBilling`, `terms.*` for use inside our change, and `@erp/recurring`.
- TSAL1 has one availability of a unit; TSAL3 and TSAL4 make and sign agreements. Their names are in `docs/design/part-52.md` 5.3 and 6.8 (`holdUnit`, `changeHold`, `markOut`, `releaseUnit`, `clashesOf`; `defineAgreementKind`, `createAgreementInChange`, `signAgreementInChange`, `amendAgreementInChange`, `cancelAgreementInChange`, `endAgreement`): `packages/server/src/rental/ports/` holds what we need of them; its first step compares it with what is merged.

## Reuse

Availability, holds and signing are called, never built. Price lists and persons are ordinary records. `@erp/rental` is new: no package was found that calculates a cheapest cover of day, week and month prices without a rental suite around it; it is 40 lines.

## Requirements

- **Q55.30 Ports.** `rental/ports/{units,availability,agreements}.ts`: interface, implementation, stand-in (refuses overlaps, runs inside the change, sends "signed"). Every call to a neighbour goes through them; a check in the step's test greps for direct imports. `agreements.ts` defines the kind `rental` (`defineAgreementKind`, `runs: true`; design section 11).
- **Q55.31 Types.** `5515` with `rt_rental`, `rt_rental_unit`, `tenant_fn.rental_guard`; record types `rental`, `rental_unit`, `rental_person`, `rental_rate` as objects of the module's layer in `templates/modules/rental/objects/`, with the named action `bill`. `module.json` as design 5.7: rank 60, `requires` `billing` and `unit`, the three roles (`rental_manager` `for: 'admins'`; `rental_desk` and `rental_viewer` `for: 'choose'`; rules for our own types only, no `grants`), `extensible: { "rental_person": { "class": null } }`. Tests run on `composeStack(['unit', 'billing', 'rental'])`; `pnpm check` (`module-layers`) passes.
- **Q55.32 The people.** Main person and extra persons; `rental.agreements.get` and the paper show every one with who checked them and when; `rental.offer` refuses `person_unchecked` when the pack says persons must be checked. Only what is needed is stored: name, phone, the contact, the fields the pack adds; all with the tag `personal`. The customer is a company or a contact, exactly one before an offer (`customer_missing`); it stays on the rental, because an invoice to a private person has no link to a contact (D10).
- **Q55.33 Terms.** The schema of `kind: 'rental'` (design 5.2), registered with `terms.define`. Prices, deposit, own risk and the charge for a late hour come from the price list for the unit, else its class, else they are empty and typed; `rental.offer` without a price: `price_missing`. Everything else comes from the price list, else the pack's section `rental` for the unit's class (`rental/pack.ts` calls `packSection(ctx, 'rental', { classKey })`, which TIP4 builds; until it is merged the file answers the neutral value, the tests hand it the section of a pack, and TRNT3S05 puts the call in), else its neutral value. The section (`packages/industry-packs/src/sections/rental.ts`, content as design 5.7) has no place for an amount. The words `rental` and `renter` in `src/words/rental.ts`; in the pack `vehicles` the module, the section and the role set `rental_desk`. `terms.set` changes the draft only.
- **Q55.34 Signed stays signed.** After signing, changing or removing the price list, the pack or the setting changes no signed rental, its price, its coming periods or its final bill. The walk of S14 changes all three after signing and looks at price and coming periods; TRNT3S08a repeats it for the final bill.
- **Q55.35 Price.** `@erp/rental` `rentFor(days, { day, week, month })` by design D14, all numbers of E3, equal to an exhaustive search for 1 to 120 days; `spreadCover(billed, used)` fills the oldest period first (E3: 40.00 and 80.00); `rental.price`. Days are calendar days of the entity's zone, first and last day included; terms may count started blocks of 24 hours on the local clock instead (`countBy: 'day' | 'hours24'`): 10:00 to 10:00 the next day is one, also in the night of 31 October 2027.
- **Q55.36 Clashes before signing.** `rental.check` lists clashes (kind, times; the record only when readable). `rental.offer` holds the unit in the same change (purpose `rental`, `mustReturn: true`) until `expiresAt`, which is also the end of the signing link; a clash refuses the offer. Only a unit of our own can be offered (`unitHolder`; `not_ours`, and `holder_unknown` for who may not see whose it is); one that is ordered and still on its way can.
- **Q55.37 Signing.** On the event `agreement.signed`, electronic or paper, once: terms signed, hold confirmed, billing agreement made (rule `whole` for a price by cover, else the terms' rule; from the planned start, or from the real one with `rentFrom: 'actual'`, then made at `start`), state `signed`; past days of the rental are confirmed by the signing (`confirmPast`). A price by cover makes lines with `proration: 'none'`. Hold gone and unit taken: `conflict` and a notification to the owner of the record; nothing is billed.
- **Q55.38 Start and extension.** `start` records time and reading and refuses a unit that has not come (`received_on` empty: `not_arrived`). Start, exchange and return hand the reading to the unit by `addUnitReading` in the same change, with the key stay and moment; a unit without a measure gets none; one lower than the unit's last is marked by part 48 and stops nothing. No step writes the unit's state, holder or `received_on` (D29; a test compares them before and after a whole rental). `extend`: the hold first; refused with `unit_taken` when it meets a confirmed booking; then the end of the billing agreement and a new version of the terms; with the rule `whole` one change ends the line at the old end, adds a line with the difference from there (E3: 80.00) and moves the end: a second period when the first is billed, else one period with both lines (280.00). The difference is worked out with the prices as signed, never with today's list. Without a signature the version says who agreed and how.
- **Q55.39 Exchange of the unit.** `exchangeUnit`: readings of both, the old stay ends and the new begins at the same instant, holds changed in the same change, after `lockUnits` with both units; the rent does not change unless new terms are given; for a rent by cover new prices are refused (`terms_fixed`, D14), and a person who wants another amount adds one charge or discount. A unit that is taken: nothing changes.
- **Q55.40 Return, once.** `return` sets the real end and reading, ends the stay, releases the hold and calls `endAgreement` for the day of the return; repeated or sent twice at once, the hold is released once and the first answer comes back (KRS8's first half).
- **Q55.41 Late.** Job `rental.overdue` (hourly): one notification per rental when the agreed end and grace have passed, naming the next booking it endangers; no charge is made here.
- **Q55.135 A rental that ended, for a group of customers.** `defineSegmentPart` (TSAL7; part 52, 6.10, A55-52-3) with the key `rental_ended`: feature `rental.core`, input two days and an optional class; sorted ids of companies or contacts page by page, read with the rights of the person who counts or sends. When TSAL7 is not in `main`, the function is there with its test and TSAL7 leaves the line.
- **Q55.42 Changing terms after signing**: a new version from a day, through TSAL4's amendment (`amendAgreementInChange`); the billing lines change with it (TRNT2 makes the adjustments: 600.00 to 660.00 from 16 April gives +30.00). With a rent by cover only the other terms can change; new prices: `terms_fixed`.
- **Q55.43 Money hidden.** `rate`, `deposit`, `own_risk`, terms, price and preview show no amount to a role for which the rental's `rate` is hidden.
- **Q55.44 Isolation**: inputs, design cases 1, 2, 4, 5; matrix `part-55-rental.test.ts`. `moduleStopped('rental')`.
- **Q55.45 Assistant**: rows with the classes of design 5.2 when TAS8 is merged.
- **Q55.46 Documents**: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add a term to a rental"), `docs/HUMAN_TODO.md` (lawyer's line), `docs/DECISIONS.md`.

Screens: Q55.47 to Q55.49, below.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Rent against exhaustive search | 0 differences, 1 to 120 days, 500 price sets | `pnpm test packages/rental/test/rent.test.ts` |
| Two offers and an extension for one unit at once, 200 rounds | never two confirmed bookings that overlap | `pnpm test packages/server/test/rental/clash.test.ts` |
| Return sent 3 times, killed between | 1 release each of 100 | `pnpm test packages/server/test/rental/return.test.ts` |
| KRS6, KRS9, K1, K2, K4 | as design section 9 | `pnpm kpi:k5`, `…/stop.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing at release (`rental.core` is off).

## Frozen clauses changed

`docs/contracts/permissions.md` 6.1, 6.2, the allow list (`packages/server/src/rental/writes.ts`); `docs/contracts/tenancy.md` 1.4; `packages/blocks/src/contract.ts` (optional member `rental`). With `- CONTRACT` lines.

## Independent review

S15 on Fable, high (money): `rentFor`, what signing starts, the guard, the release, hidden money. Isolation cases by the same reviewer.

## Out of scope

Photos and condition, damage, delay's charge, final bill, deposit (TRNT3); online booking; checking a person's licence at an outside register (TIP7, TSAL5).

## Decisions taken by default

- Rent counts from the planned start; an extension needs no new signature unless the setting asks for one.
- The offer holds the unit; it is not only checked.
- Rent stops at the agreed end; TRNT3's delay rule follows.

## What this track uses of part 48

The unit: `unitType`, `unitHolder`, `lockUnits`, `addUnitReading`, the fields `class`, `title`, `received_on`, `usage_measure` (TIP2), all in `rental/ports/units.ts`. The module's layer and `composeStack` (TIP8). Section, words and the pack `vehicles` (TIP1). The block `module_panels` on the rental's page (TIP14).

## Screens

Rules for all screens: design section 7 (states, phone, words, hidden amounts). Each block follows `docs/BLOCKS.md` (settings, lazy component, registered in `standard.ts`), reads only through its hook, uses `start/end` and tokens, and has component tests for every state, right to left and 390 pixels of width. One browser path per track; `pnpm test:a11y` covers its pages.

- **Q55.47 Lists, calendar, price lists** from existing blocks as objects of the layer in `templates/modules/rental/objects/pages.json` (keys `rental_list`, `rental_page`, `rental_calendar`, `rental_prices`): rentals with the views out, late, coming, to settle; a calendar of rentals; price lists with a form; menu lines; each empty view says what to do first.
- **Q55.48 The rental**: block `rental.agreement` on the rental's page and as the drawer "new rental": customer or person, unit, times, persons, terms from the price list; the price and clashes appear while typing, with the kind and times of a clash; what differs from the standard terms is marked; offer with its end; state; coming bills (`recurring.billing` beside it). The page also has the block `module_panels` with `on: 'rental'`, where other modules (TFIN6's deposit) register. On a phone one part at a time.
- **Q55.49 At the unit**: drawers start, extend, exchange, return, for one hand on a phone: time, reading, and before saving what follows (new end and amount; "taken from 14 May"; late by how much). Sent twice by a bad connection: once. Browser path `e2e/rental.spec.ts`: new rental, offer on paper, start, return.

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT1S01 | Neighbours compared | check | the merged names of TIP1, TIP2, TIP8, TIP14, TSAL1, TSAL3, TSAL4 against the ports; `docs/DECISIONS.md` | opus, high | opus, high | Q55.30 |
| TRNT1S02 | Ports and stand-ins | build | `pnpm test packages/server/test/rental/ports.test.ts` | opus, high | opus, high | Q55.30 |
| TRNT1S03 | Tables, types, module `rental` | build | `5515`, objects, roles, `module.json`; `pnpm check`. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.31 |
| TRNT1S04 | Rent | build | `packages/rental` `rentFor` with its search | sonnet, medium | opus, high | Q55.35 |
| TRNT1S05 | Terms, the pack's section and words | build | `…/terms.test.ts`, `pnpm test packages/industry-packs` | opus, high | opus, high | Q55.33 |
| TRNT1S06 | Create, persons, reading | build | `…/agreement.test.ts` | sonnet, medium | opus, high | Q55.32 |
| TRNT1S07 | Offer and signing | build | `…/sign.test.ts`, `clash.test.ts` | opus, high | opus, high | Q55.36, Q55.37 |
| TRNT1S08 | Start, extension, change of terms | build | `…/extend.test.ts` | opus, high | opus, high | Q55.38, Q55.42 |
| TRNT1S09 | Exchange, return, late | build | `…/exchange.test.ts`, `return.test.ts`, `segment.test.ts` | opus, high | opus, high | Q55.39 to Q55.41, Q55.135 |
| TRNT1S10 | Hooks, stop, assistant's rows | build | `useRental`; `stop.test.ts` | sonnet, medium | opus, high | Q55.44, Q55.45 |
| TRNT1S11 | Screens: lists, calendar, price lists | build | template pages, seeded workspace; component tests, `pnpm test:a11y` | sonnet, medium | opus, high | Q55.47 |
| TRNT1S12 | Screen: the rental | build | block `rental.agreement`. `pnpm test packages/blocks/test/rental.agreement`, `pnpm test:a11y` | opus, high | opus, high | Q55.48 |
| TRNT1S13 | Screens at the unit | build | the drawers; `pnpm test:e2e e2e/rental.spec.ts`, `pnpm test:a11y` | opus, high | opus, high | Q55.49 |
| TRNT1S14 | Isolation, rights, a walk | test | cases, matrix, and one rental from offer to return with two periods billed, standards changed after signing | opus, high | opus, high | Q55.34, Q55.43, Q55.44 |
| TRNT1S15 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT1S15` | opus, high | **fable, high** | all |
| TRNT1S16 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q55.46 |

Order: S01, S02; S03 and S04 beside each other; S05, S06; S07; S08, S09; S10; S11, S12, S13; S14; S15; S16.
