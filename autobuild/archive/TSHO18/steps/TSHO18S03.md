# TSHO18S03 · Searching, matching, the fee, the terms and the lists

## Outcome

One rule says when a listing fits a wanted list, together with a table of cases that a later track runs against the same rule in SQL. Beside it stand the calculation of a fee that is nothing today, the terms a
member reads before turning the market on, and the lists of codes later tracks build on.

## How this step is checked

- `pg_ctlcluster 16 main start` once, then the test files under "Done when" by path (`pnpm test <file>`, no vitest project
  named), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another.
- **Nobody runs a whole `pnpm verify` here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it; the track session runs it
  once, at closing. The report has a line that begins `Verify: exit 0`, which means the step's own tests and the three `--only` runs.
- Neutral words everywhere (unit, seller, buyer, maker, model, listing). In `src` the words `deal`, `contact`, `company`, `companies` may stand neither as an identifier nor as a whole word in a string (check `no-crm-code`;
  `deal_agreed` is fine). No account name, key, private detail or name of an AI model. Choices left to you: a line `Decided: …` in the report.

## Read

- `packages/market/src/form.ts`, `src/docs.ts`, `src/bytes.ts`, `src/index.ts`; `packages/market/test/surface.test.ts`

## Owns

`packages/market/src/find.ts`, `match.ts`, `match-cases.ts`, `fee.ts`, `terms.ts`, `lists.ts`, `index.ts`; `packages/market/test/match.test.ts`, `fee.test.ts`, `terms.test.ts`, `lists.test.ts`, `surface.test.ts`.

## Do not change

Any other file of `packages/market`, other packages, `tools/`, `.dependency-cruiser.cjs`.

## Q56.1809 The columns searched

- `findOf(doc, { classKey, eurMinor }): MarketFind` = `{ classKey, makerNorm, modelNorm, modelYear, usageBase, usageMeasure, priceMinor, currency, priceEurMinor, country, region, words }`. `makerNorm` and `modelNorm` by
  `normName`, null when there is nothing left. `eurMinor` is given by the caller, null without a rate.
- `usageBase` is the amount in whole base units from a table: `km` 1, `mi` 1.609344, `nmi` 1.852 (measure `distance`), `h` 1 (measure `hours`); for measure `count` the amount itself, whatever is counted. Unknown unit, or a unit
  that does not belong to the measure: null. Computed from the decimal text with `BigInt`, rounded half up once.
- `words`: words, maker, model, variant, facts (label and value), equipment, condition, every language, joined by a line feed, at most 20,000 characters (code points), never half a character.
- `findOfWanted(doc, { eurMinor }): WantedFind` = `{ classKeys, makerNorm, modelNorms, yearFrom, yearTo, usageMaxBase, usageMeasure, priceMaxMinor, currency, priceMaxEurMinor, countries }`, by the same functions.

## Q56.1810 `matches(wanted: WantedFind, listing: MarketFind): boolean`

"All that is named must fit: one of the classes; the maker; one of the models, equal or as a beginning of the listing's model; year from and to; usage at most; price at most, in euro when the currencies differ; the country.
**What a listing does not say is no reason to leave it out**, except class, maker and model."

- Settled: "does not say" is a null; also a usage in another measure than the one asked, a usage that has no base, and a price in another currency when one of the two euro amounts is null. Edges are inside
  (year equal to `yearFrom`, price equal to the most). In the same currency the minor units are compared and euro is not looked at. No countries: every country. A wanted `usageMax` without a base asks nothing.
  A wanted search without class, maker and model names nothing (as in `parseWanted`) and matches nothing.
- `whyMatch(wanted, listing): MatchReason[]`: empty when it does not match, else for each thing named, in this order: `class`, `maker`, `model`, `year`, `usage`, `price`, `country`, or `year_not_said`, `usage_not_said`, `price_not_said`.
- `match-cases.ts`: `MATCH_CASES: readonly { name: string; wanted: WantedFind; listing: MarketFind; fits: boolean }[]`, at least 60, built from one base and what differs, so that it stays small; exported from the index (a bundler
  drops it where it is unused). Every rule and every edge above has a case that fits and one that does not; no two cases have the same name. It is data only: `null`, numbers, strings, lists.

## Q56.1816 `feeOf(schedule, amount): number | null`

- `FeeSchedule = { format: 1; parts: { from; basisPoints; fixedMinor }[]; minMinor; maxMinor: number | null }`, "rounded half up once at the end. `FEE_NONE` answers 0 for every amount and is the only schedule in use."
- Settled: the parts are steps of the amount. Each takes its basis points of what lies between its `from` and the next part's `from`, plus its `fixedMinor` once when the amount is above its `from`; the sum is rounded, then
  held between `minMinor` and `maxMinor`. `BigInt` throughout. `FEE_NONE` has no part, 0 and null. Null for an amount that is no whole number from 1 to 1,000,000,000,000, and for a schedule out of order (first `from` 0,
  rising; basis points 0 to 10,000; whole numbers from 0; least not above most).

## Q56.1817 The terms

- `MARKET_TERMS: readonly { version; from; text: Text; publicText: Text; graceDays }[]`; version 1 has only `en`, `from` 1798588800000 (30 December 2026, UTC) and `graceDays` 0. A test holds every later version to at least 30 days, rising versions
  and rising `from`. `termsBytes(version): string | null` is `bytesOf` of the whole entry, null for a version that is not there; a test freezes the text of version 1 by its SHA-256 (hashed in the test, never in `src`).
- The first line of both texts begins `DRAFT, not in force:` and says that a lawyer has to confirm them before anybody can turn the market on.
- Plain, short sentences for a person who runs a small business; "member" for a business on the market, "agreement" for what two members make. No promise that is not listed here. `text` says:
  1. An offer binds the buyer for 48 hours; it can be taken back in the first ten minutes; a change of the listing ends it. The seller reads the name, the country and the message of
     whoever makes an offer for a fixed price. When the seller accepts, an agreement is made.
  2. A bid binds and cannot be taken back. A bid that was outbid stays binding until the auction ends, because it can become the highest again. A bid in the last two minutes moves the end, at most 60 times. The highest bid at or
     above the seller's secret lowest price is an agreement; of that price others read only "reached" or "not yet reached". The seller may cancel an auction until its end; once there are bids, with a reason the bidders read.
  3. Who may read what: every member reads a listing and the seller's name, country and region; a seller can hide the name until there is an agreement. Every member reads a wanted list with the name of the member it belongs to. In an auction, and only there, a bidder is
     shown as a number.
  4. What is sent at an agreement: to both the listing as published and each other's legal details; to the buyer also the unit's class, its identity numbers and the place where it stands. Nothing else is added.
  5. The market and its data stand in the EU. There is no fee. The buyer pays the seller directly.
  6. Turning it off is possible at any time and ends the own listings, offers, wanted lists and auctions at once; an auction whose time is already over is settled first, and agreements stay.
  7. Ending an agreement needs both sides. One side alone can end it when the other has left the platform; or, before the unit was handed over, when the other has never answered or its account is not active, 14 days after saying so and, while
     the other is active, 30 days after the agreement. Days in which the other side's account can only read or is shut do not count.
  8. Reports are looked at by people of the platform, who can stop a listing or a member, say why, and answer an appeal.
- `publicText` (the second, separate consent): a listing marked public can be read by anybody on the public marketplace, only with the seller's name, a fixed price with tax or on the margin or "ask for the price", never an auction; a visitor's question goes
  to the seller alone; it is turned off apart from the market; reports as above.

## Q56.1818 The lists (each `as const`, with its type; "Later tracks add at the end of a list")

- `MARKET_NEWS_KINDS`: `offer_new`, `offer_accepted`, `offer_declined`, `offer_expired`, `offer_void`, `offer_taken_back`, `listing_withdrawn`, `listing_held`, `listing_released`, `listing_ended`, `wanted_match`, `deal_agreed`, `deal_changed`,
  `member_off`, `member_stopped`, `bid_outbid`, `bid_first`, `bid_high_again`, `reserve_reached`, `auction_over`, `auction_moved`, `auction_cancelled`.
- `MARKET_REFUSALS`: `MARKET_NOT_AVAILABLE`, `changed`, `offer_open`, `offer_bound`, `own_listing`, `currency`, `limit`, `invalid`, `pictures_missing`, `auction_only`, `wrong_state`, `too_late`, `key_reused`.
- `MARKET_WHY`: `member_off`, `stopped`, `closed`, `terms_over`, `key_off`, `unit_gone`, `measure`, `listing_changed`, `listing_over`, `checking`, `no_answer`, `party_gone`.

## Done when

- `match.test.ts`: every case of `MATCH_CASES`; `whyMatch` is empty exactly where `matches` is false, over the table and 2,000 generated pairs; the units of `usageBase`, with half and just under half; the cut of `words`.
- `fee.test.ts`: `FEE_NONE` over the whole range; a schedule of three parts worked out by hand; the rounding at exactly half; least and most; 1,000,000,000,000 without loss; each null.
- `terms.test.ts`: the tests named above, and that each of the eight points is there (by a word it cannot do without).
- `lists.test.ts`: each list equals the literal above, in order.
- `surface.test.ts` names the new exports; `size.test.ts` (40,000 bytes), `words.test.ts`, `imports.test.ts` still pass.
- The three `--only` runs exit 0; the report has `Verify: exit 0` and the size printed by `size.test.ts`.

## Out of scope

SQL, rates, charging anybody, texts of a screen, states and auctions (S04).
