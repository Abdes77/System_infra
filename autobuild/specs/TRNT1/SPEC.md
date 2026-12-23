# Spec of track TRNT1: rental agreements

Part 55, rental and storage (`docs/design/part-55.md`; read "In plain language", D11 to D15, sections 3.2, 4 (E3), 5.2, 6, 11). A company rents out a unit: the people, the period, the price, the terms as signed, the start,
an extension, another unit in its place, and the return. The rent is billed by TRNT2's engine. Needs: TSAL1, TSAL4, TRNT2. Migrations 5515 to 5529. Step ids `TRNT1S01` and on. Branch `claude/final-build-trnt1`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models), 14 (context) and 15 (scale) of `autobuild/COORDINATION.md`. Step gates run the step's own checks plus
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from `packages/i18n/locales` in every language file
there and use neutral words; a word of one trade stands only in a pack or a test's example. New feature keys start off. Tenant data only through `getTenantDb`, writes only through `commitChange`,
ids from `newId()`. Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence `CLAUDE.md` allows; the report says what was looked at.
Where a merged neighbour differs from this text, its code is right: map the name in the port file and write one `docs/DECISIONS.md` line.

**Hold.** The track is held by the owner's order 61 until the unit record's interface (part 48: TIP1, TIP2) is in `main` or in the lane.

## Where the track starts

- Nothing about rental is in the repository. Typed tables: `packages/records/src/model/typed-tables.ts` with `system` columns that the store drops from what people send; system writes: `packages/records/src/store/documents.ts` (T15D).
- TRNT2 has `createBillingAgreement`, `changeBillingLines`, `setBillingEnd`, `settleBilling`, `terms.*` for use inside our change, and `@erp/recurring`.
- TSAL1 has one availability of a unit; TSAL3 and TSAL4 make and sign agreements. Their designs did not exist when this was written: `packages/server/src/rental/ports/` holds what we need of them; its first step compares it with what is merged.

## Reuse

Availability, holds and signing are called, never built. Price lists and persons are ordinary records. `@erp/rental` is new: no package was found that calculates a cheapest cover of day, week and month prices without a rental suite around it; it is 40 lines.

## Requirements

- **Q55.30 Ports.** `rental/ports/{units,availability,agreements}.ts`: interface, implementation, stand-in (refuses overlaps, runs inside the change, sends "signed"). Every call to a neighbour goes through them; a check in the step's test greps for direct imports.
- **Q55.31 Types.** `5515` with `rt_rental`, `rt_rental_unit`, `tenant_fn.rental_guard`; record types `rental`, `rental_unit`, `rental_person`, `rental_rate` as template objects in `templates/modules/rental/objects/` (design A48-55-1) with roles' rules and the named action `bill`; a test workspace that has them.
- **Q55.32 The people.** Main person and extra persons; `rental.agreements.get` and the paper show every one with who checked them and when; `rental.offer` refuses `person_unchecked` when the pack says persons must be checked. Only what is needed is stored: name, phone, the contact, the fields the pack adds.
- **Q55.33 Terms.** The schema of `kind: 'rental'` (design 5.2), registered with `terms.define`. Defaults come from the price list for the unit, else its class, else the pack, else neutral ones; `terms.set` changes the draft only.
- **Q55.34 Signed stays signed.** After signing, changing or removing the price list, the pack or the setting changes no signed rental, its price, its coming periods or its final bill: one test goes through all three.
- **Q55.35 Price.** `@erp/rental` `rentFor(days, { day, week, month })` by design D14, all numbers of E3, equal to an exhaustive search for 1 to 120 days; `rental.price`. Days are calendar days of the entity's zone, first and last day included; terms may count started 24 hours instead (`countBy: 'day' | 'hours24'`).
- **Q55.36 Clashes before signing.** `rental.check` lists clashes (kind, times; the record only when readable). `rental.offer` holds the unit in the same change until `expiresAt`, which is also the end of the signing link; a clash refuses the offer.
- **Q55.37 Signing.** On the event, electronic or paper, once: terms signed, hold confirmed, billing agreement made (rule `whole` for a price by cover, else the terms' rule; from the planned start, or from the real one with `rentFrom: 'actual'`, then made at `start`), state `signed`. Hold gone and unit taken: `conflict` and a notification to the owner of the record; nothing is billed.
- **Q55.38 Start and extension.** `start` records time and reading. `extend`: the hold first; refused with `unit_taken` when it meets a confirmed booking; then the end of the billing agreement and a new version of the terms; the rule `whole` gets a second period with the difference (E3: 80.00).
- **Q55.39 Exchange of the unit.** `exchangeUnit`: readings of both, the old stay ends and the new begins at the same instant, holds changed in the same change; the rent does not change unless new terms are given. A unit that is taken: nothing changes.
- **Q55.40 Return, once.** `return` sets the real end and reading, ends the stay and releases the hold; repeated or sent twice at once, the hold is released once and the first answer comes back (KRS8's first half).
- **Q55.41 Late.** Job `rental.overdue` (hourly): one notification per rental when the agreed end and grace have passed, naming the next booking it endangers; no charge is made here.
- **Q55.42 Changing terms after signing**: a new version from a day, through TSAL4's amendment; the billing lines change with it (TRNT2 makes the adjustments).
- **Q55.43 Money hidden.** `rate`, `deposit`, `own_risk`, terms, price and preview show no amount to a role for which the rental's `rate` is hidden.
- **Q55.44 Isolation**: inputs, design cases 1, 2, 4, 5; matrix `part-55-rental.test.ts`. The stop key `rental`.
- **Q55.45 Assistant**: rows with the classes of design 5.2 when TAS8 is merged.
- **Q55.46 Documents**: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add a term to a rental"), `docs/HUMAN_TODO.md` (lawyer's line), `docs/DECISIONS.md`.

Q55.47 to Q55.49 are free.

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

`docs/contracts/permissions.md` 6.1, 6.2, the allow list (`packages/server/src/rental/writes.ts`); `docs/contracts/tenancy.md` 1.4. With `- CONTRACT` lines.

## Independent review

S12 on Fable, high (money): `rentFor`, what signing starts, the guard, the release, hidden money. Isolation cases by the same reviewer.

## Out of scope

Photos and condition, damage, delay's charge, final bill, deposit (TRNT3); online booking; checking a person's licence at an outside register (TIP7, TSAL5).

## Decisions taken by default

- Rent counts from the planned start; an extension needs no new signature unless the setting asks for one.
- The offer holds the unit; it is not only checked.
- Rent stops at the agreed end; TRNT3's delay rule follows.

## Assumptions about part 48 used here

A48-1, A48-2, A48-5, A48-6, A48-7 and A48-55-1, A48-55-2 (design section 11). All in `rental/ports/units.ts` and the template folder.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Rental with persons, terms, price, clashes, state, coming bills | `rental.agreements.*`, `rental.terms.*`, `rental.price`, `recurring.agreements.preview` |
| Start, extend, exchange, return on a phone | `rental.start`, `.extend`, `.exchangeUnit`, `.return` |
| Calendar of units | TSAL1's |

## Step outline

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TRNT1S01 | Neighbours compared | check | the merged names of TIP2, TSAL1, TSAL3, TSAL4 against the ports; `docs/DECISIONS.md` | opus, high | opus, high | Q55.30 |
| TRNT1S02 | Ports and stand-ins | build | `pnpm test packages/server/test/rental/ports.test.ts` | opus, high | opus, high | Q55.30 |
| TRNT1S03 | Tables and types | build | `5515`, template objects, test workspace. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q55.31 |
| TRNT1S04 | Rent | build | `packages/rental` `rentFor` with its search | sonnet, medium | opus, high | Q55.35 |
| TRNT1S05 | Terms and defaults | build | `…/terms.test.ts` | opus, high | opus, high | Q55.33, Q55.34 |
| TRNT1S06 | Create, persons, reading | build | `…/agreement.test.ts` | sonnet, medium | opus, high | Q55.32 |
| TRNT1S07 | Offer and signing | build | `…/sign.test.ts`, `clash.test.ts` | opus, high | opus, high | Q55.36, Q55.37 |
| TRNT1S08 | Start, extension, change of terms | build | `…/extend.test.ts` | opus, high | opus, high | Q55.38, Q55.42 |
| TRNT1S09 | Exchange, return, late | build | `…/exchange.test.ts`, `return.test.ts` | opus, high | opus, high | Q55.39 to Q55.41 |
| TRNT1S10 | Hooks, stop, assistant's rows | build | `useRental`; `stop.test.ts` | sonnet, medium | opus, high | Q55.44, Q55.45 |
| TRNT1S11 | Isolation, rights, a walk | test | cases, matrix, and one rental from offer to return with two periods billed | opus, high | opus, high | Q55.43, Q55.44 |
| TRNT1S12 | Independent review | review | findings repaired. `node tools/checks/findings.mjs --closed TRNT1S12` | opus, high | **fable, high** | all |
| TRNT1S13 | Acceptance and documents | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | sonnet, medium | Q55.46 |

Order: S01, S02; S03 and S04 beside each other; S05, S06; S07; S08, S09; S10; S11; S12; S13.
