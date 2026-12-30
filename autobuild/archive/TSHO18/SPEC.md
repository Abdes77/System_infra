# Spec of track TSHO18: the pure rules of the market

Part 56 (`docs/design/part-56.md`; read the words at the top, D24, D27, D32 to D36, D39, section 3 (rows 5620 to 5630), 4.6, 4.7, KSHO11 and KSHO17 in section 9). One package, `packages/market` (`@erp/market`): what a listing, a wanted list and a company's profile may hold, what free text may not hold, when a listing fits a wanted list, how an auction runs, which state follows which, what a fee would be, and the terms. No database, no server, no screen. Needs: nothing. Migrations: none. Feature keys: none. Branch `claude/final-build-tsho18`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. One full `pnpm verify` in the acceptance step. Neutral words only (unit, seller, buyer, maker, model, listing). Texts of screens belong to the catalog; the terms are data and stand here.

## Where the track starts

- Nothing of a market exists in the code. `packages/money` and `packages/stock` are the pattern of a pure package: `private`, one export `./src/index.ts`, `sideEffects: false`, `test/imports.test.ts` that reads every import.
- `tools/checks/layout.mjs` lists the folders of `packages/`: `market` is added there.
- `LocalizedText` stands in `@erp/config`, which imports the database package. So this package has its own `Text` of that shape.

## Reuse

`zod` (in the catalog) for the strict schemas, `fast-check` (in the catalog) for the tests, `@erp/money` for the list of currencies. Nothing else is planned; S01 says what npm has for finding telephone numbers, and its size.

## Requirements

- **Q56.1801 The package.** `packages/market`, imports only `zod` and `@erp/money`; no `node:` module, no `Date.now()`, no `Math.random()`, no `Intl` with the machine's own language. Every function is pure and total: a wrong input is an answer (`{ ok: false, issues }`), never a throw. A time is whole milliseconds since 1970 in UTC, given by the caller; an amount is a whole number of minor units from 1 to 1,000,000,000,000; a sum is computed with `BigInt`. At most 40 kB unpacked by a bundler without `zod`, since the publishing screen loads it.
- **Q56.1802 `Text` and names.** `Text = Readonly<Record<string, string>>`: 1 to 10 languages, a key as `en`, `ar` or `ar-XB`. Every string is stored in Unicode form NFC, trimmed, without control characters except a line feed where a limit below says "lines", and without characters that change the direction of text (U+202A to U+202E, U+2066 to U+2069) or have no width. `normName(s)`: NFKD, marks removed, lower case, only letters and digits left; it makes `maker_norm` and `model_norm`, here and nowhere else.
- **Q56.1803 `ListingDoc`** exactly as in design 4.6, `format: 1`. Limits: each language of `words` 3 to 120 characters, `classWord` 1 to 60; `maker`, `model`, `variant`, `colour` 80; `year` 1850 to 2100; `usage.amount` a decimal string of at most 9 digits and 2 decimals, `usage.unit` 10; 40 `facts` with a label of 60 and a value of 200 per language; 200 `equipment` of 120; `condition` 4,000, lines; `price` as amounts above, a currency `@erp/money` knows; `place.country` two capital letters, `place.region` 80; `availableFrom` a real day `YYYY-MM-DD`; `pictures` 0 to 20. The whole in the form of Q56.1806 at most 65,536 bytes.
- **Q56.1804 `WantedDoc`.** `{ format: 1; words: Text; text: string | null /* 1,000, lines */; classKeys: string[] /* <= 10 */; maker: string | null; models: string[] /* <= 10 */; yearFrom, yearTo: number | null; usageMax: { amount; measure; unit } | null; priceMax: { amount; currency } | null; countries: string[] /* <= 30, empty = every country */ }`. At least one of class, maker or model is named. `yearFrom` is not above `yearTo`.
- **Q56.1805 `MarketProfile`.** `{ format: 1; name; legalName; registrationNumber; taxNumber: string | null; address: { lines: string[] /* 1 to 3 */; postalCode; city; country }; region; email; phone: string | null }`, each at most 120 characters. All but `taxNumber` and `phone` are needed before the market can be turned on. `shownProfile(p)` gives what every member may read: `{ name, country, region }` and no other member. The whole is seen by the other side of a deal only.
- **Q56.1806 Strict, and one form of bytes.** `parseListing`, `parseWanted`, `parseProfile`, `parseDealTerms` take `unknown`. An unknown member anywhere, at any depth, is an issue `unknown_member` with its path; so are `__proto__` and a number where a string belongs. Nothing is dropped silently and nothing is corrected but the text form of Q56.1802. An issue holds a path and a code, never the value. `bytesOf(doc): string` is the one text of a document: members sorted by code unit, no space, no `undefined`. The server hashes that text with SHA-256 and stores that text; `parse(JSON.parse(bytesOf(d)))` gives `d` again.
- **Q56.1807 No member for a secret.** The types have no member for an identifier, a cost, a margin, a purchase, a customer, a record id, a file id or a note. A test keeps the list of all member names of the four documents; a new name fails it until an independently reviewed change.
- **Q56.1808 `textIssues(text, { identifiers, names? })`** → `{ kind: 'identifier' | 'phone' | 'email' | 'web' | 'name'; at; length }[]`, positions in the text as given, so that the screen can mark them. `listingTextIssues(doc, …)` runs it over **every** string of a document, labels and equipment too, and adds the path. Before looking, the text is brought to NFKC, digits of other scripts to 0 to 9, characters without width removed.
  - *identifier*: each given identifier of 5 characters or more, compared without spaces, dashes, dots and slashes and without case, also when it runs over two words. One of fewer than 5 characters is looked for as a whole word.
  - *phone*: 7 to 15 digits with spaces, dots, dashes, slashes or brackets between them that begin with `+`, `00` or `0`; or 9 to 15 such digits in a row without a letter. A price such as `1 250 000`, a year span and a measure such as `120/80 16` are no hit.
  - *email*: the usual form, and with `(at)`, `[at]`, `(dot)`, `[dot]`.
  - *web*: `http`, `www.`, or a name ending in one of a short list of endings kept in the package, followed by a space, a slash or the end.
  - *name*: given by the caller when the listing hides who sells: `name`, `legalName`, the domain of the profile's e-mail address, compared as an identifier.
  - Not promised, and said on the screen: a number in words, a postal address, any other name.
- **Q56.1809 The columns searched.** `findOf(doc, { classKey, eurMinor }): MarketFind` = `{ classKey, makerNorm, modelNorm, modelYear, usageBase, usageMeasure, priceMinor, currency, priceEurMinor, country, region, words }`. `usageBase` is the amount in whole base units: kilometres, hours or pieces, from a table (`km`, `mi`, `nmi`, `h`); an unknown unit gives null. `words` is the text searched: words, maker, model, variant, facts, equipment, condition, at most 20,000 characters. `eurMinor` is given by the caller, null without a rate.
- **Q56.1810 `matches(wanted: WantedFind, listing: MarketFind)`.** All that is named must fit: one of the classes; the maker; one of the models, equal or as a beginning of the listing's model; year from and to; usage at most; price at most, in euro when the currencies differ; the country. **What a listing does not say is no reason to leave it out**, except class, maker and model. `whyMatch` gives the reasons as codes for the screen. TSHO7 writes the same rule in SQL and a generated test compares both, so the rule is a table of cases in `packages/market/src/match-cases.ts`, exported for tests.
- **Q56.1811 Steps of an auction.** `Steps = { kind: 'fixed'; step } | { kind: 'table'; rows: { from; step }[] }`, 1 to 12 rows, the first from 0, rising, each step at least 1. `nextBid({ start, high, steps })`: `start` without a bid, else the highest bid and the step of the row it falls in. `checkAuctionPlan`: 1 hour to 14 days long, start at least 1, reserve null or at least the start, start time not before now and at most 60 days ahead.
- **Q56.1812 `checkBid(auction, bid, now)`** → `{ ok: true; endsAt; extended; reached }` or `{ ok: false; code }`, codes in this order of asking: `not_open` (planned, closed, cancelled, before the start), `too_late` (`now >= endsAt`: a bid at the very moment of the end is late), `own_listing`, `currency`, `too_low` (under `nextBid`), `too_high` (over the largest amount). The highest bidder may raise his own bid, since he may want to reach the reserve. Above the next step any amount counts as it is.
- **Q56.1813 The end.** `auctionEnd({ endsAt, extended }, bidAt)`: a bid in the last 120,000 ms moves the end to `bidAt + 120,000` when that is later, at most 60 times; after the 60th the end stays. `auctionResult({ high, reserve, bids })` → `sold`, `not_reached`, `no_bids`; at the reserve is sold. `shownState` gives what others may read: highest amount, number of bids, `none`, `reached` or `not_yet`, the end; **the reserve is in no answer of this function**. `resumed({ endsAt }, stoppedMs)` lengthens a running auction by the time of a stop (TSHO17).
- **Q56.1814 States.** Four tables of allowed moves with who may make each (`seller`, `buyer`, `time`, `platform`), and `canMove(kind, from, to, by)`:

  | Kind | Moves |
  | --- | --- |
  | listing | `live` → `held` (platform), `agreed` (seller, time), `withdrawn` (seller, platform), `ended` (time), `cancelled` (seller, platform); `held` → `live` (platform), `withdrawn`, `cancelled`. Every other state is an end |
  | offer | `outbid` → `open`, `void` (platform), `expired` (time). `open` → `outbid` (platform), `accepted`, `declined` (seller), `taken_back` (buyer), `expired` (time), `void` (platform; seller by a change of the listing or by turning off) |
  | auction | `planned` → `open` (time), `cancelled`; `open` → `closed` (time), `cancelled` |
  | deal | of the two sides: `sellerSays` is `null`, `handed_over`, `cancel`, `problem`; `buyerSays` is `null`, `received`, `cancel`, `problem` |

  `dealState(seller, buyer, agreedAt, handedOverAt, now)`, a side being `{ says, at, cancelAt, active, quietFrom }` (`at`: the time of its last word, also of one taken back; null when it never said any; `quietFrom`: the last hour in which its workspace was read-only or shut, null when never), or null after its company was deleted: `disputed` when one says `problem`; `cancelled` when both say `cancel`, or one does and the other side is gone (`party_gone`), or one does, the unit was not handed over (`handedOverAt` null), the other has never said anything (`at` null) or its account is not active, **at least 14 days have passed since that `cancel` and since the other's `quietFrom`** and, while the other is active, 30 days since `agreedAt` (`no_answer`); `done` when the buyer says `received`, or 14 days after `handed_over` and after the buyer's `quietFrom`; `handed_over`; else `agreed`. One `cancel` alone otherwise changes nothing and is told to the other side. A side can take back its own `problem`, and its `cancel` while the other has not said it. `cancelled` and `done` are ends.
- **Q56.1815 `DealTerms`.** `{ format: 1; how: 'offer' | 'auction'; listingSha256; words: Text; amount; currency; tax; seller: MarketProfile; buyer: MarketProfile; termsVersion: number; agreedAt: number; fee: { amount; currency } }`: what both sides keep. Both profiles are inside, frozen, so that a deal can be read when one side has left the market.
- **Q56.1816 `feeOf(schedule, amount)`.** `{ format: 1; parts: { from; basisPoints; fixedMinor }[]; minMinor; maxMinor: number | null }`, rounded half up once at the end. `FEE_NONE` answers 0 for every amount and is the only schedule in use (C56-1).
- **Q56.1817 The terms.** `MARKET_TERMS: { version; from; text: Text; publicText: Text; graceDays: number }[]`, version 1 as a draft in English, marked so in its first line; at least 30 `graceDays` for each later version. `termsBytes(version)` is the text hashed. They say, in plain words: an offer and a bid bind, an outbid bid until the end; who may read what; what is sent to the other side at a deal (the listing as published, each other's legal details, and from the seller the identity numbers and the place of the unit); that the market stands in the EU; no fee; how to turn it off and what that ends; when one side alone can end a deal; that reports are looked at. A lawyer confirms them (12.TSHO-2) before anybody may turn the market on (D41).
- **Q56.1818 The words others build on.** Exported lists with their types, frozen by a test: `MARKET_NEWS_KINDS` (`offer_new`, `offer_accepted`, `offer_declined`, `offer_expired`, `offer_void`, `offer_taken_back`, `listing_withdrawn`, `listing_held`, `listing_released`, `listing_ended`, `wanted_match`, `deal_agreed`, `deal_changed`, `member_off`, `member_stopped`, `bid_outbid`, `bid_first`, `bid_high_again`, `reserve_reached`, `auction_over`, `auction_moved`, `auction_cancelled`), `MARKET_REFUSALS` (the codes of Q56.707 of TSHO7), `MARKET_WHY` (why something ended). Later tracks add at the end of a list.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO17, the pure half: 1,000 documents with a marked secret as an extra member at every depth and in every free text, written in 12 ways (spaces, dashes, other digits, no-width characters) | 0 accepted without an issue | `pnpm test packages/market/test/secrets.test.ts` |
| KSHO11, the pure half: 10,000 generated auctions against a second model written apart from the code: winner, end, late bid, extension, reserve told | 0 different | `pnpm test packages/market/test/auction-model.test.ts` |
| Honest texts: 300 descriptions of boats, machines, pumps and trailers with prices, sizes, years and part numbers | at most 2 % with a false hit | `pnpm test packages/market/test/text.test.ts` |
| Hostile input: 20,000 generated values of any shape to each parser | 0 throws, at most 5 ms each | `pnpm test packages/market/test/hostile.test.ts` |
| Speed: `matches` over 100,000 pairs; `textIssues` on 4,000 characters | 200 ms; 5 ms | `pnpm test packages/market/test/speed.test.ts` |

## What changes for people using the app

Nothing.

## Independent review

S07, Opus at high effort: the list of member names (Q56.1807), what `textIssues` lets through, times at the edge of an auction, `shownState` and `shownProfile`. Who wins and what leaves a company is looked at again on Fable in TSHO14 and TSHO7.

## Frozen clauses changed

None.

## Owns, and shared files

`packages/market/**`. Shared: `tools/checks/layout.mjs` (one line), `docs/ARCHITECTURE.md` (one section), `pnpm-lock.yaml`.

## Browser time

None.

## Out of scope

Hashing, storing, prices in euro, rates, pictures, news as rows (TSHO7); the patterns that stop a listing for staff, middle prices and marks of the same unit (TSHO17, TSHO7); automatic bidding up to a limit; ratings.

## Decisions taken by default

- `parseListing` refuses instead of cutting: the listing would differ from what the person saw.
- A part number of nine digits stops the button; the screen says to write a letter in front.

## Screens

None.

## Step outline

S01 first; then S02, S03, S04 and S05 side by side, each in files of its own (`text.ts`, `find.ts` and `match.ts`, `auction.ts`, `states.ts` with `fee.ts` and `terms.ts`); then S06, S07, S08.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO18S01 | The package and its documents | build | `package.json`, schemas, `bytesOf`, member list, import test. `pnpm test packages/market` | sonnet, medium | opus, high | Q56.1801 to Q56.1807, Q56.1815 |
| TSHO18S02 | What free text may not hold | build | `textIssues`, its texts. `text.test.ts` | sonnet, medium | opus, high | Q56.1808 |
| TSHO18S03 | Searching and matching | build | `findOf`, `matches`, the table of cases. `match.test.ts` | sonnet, medium | opus, high | Q56.1809, Q56.1810 |
| TSHO18S04 | Auctions | build | steps, `checkBid`, `auctionEnd`, result, resumed. `auction.test.ts` | sonnet, medium | opus, high | Q56.1811 to Q56.1813 |
| TSHO18S05 | States, fee, terms, lists | build | the four tables, `dealState`, `feeOf`, terms version 1, the exported lists. `states.test.ts`, `fee.test.ts` | sonnet, medium | opus, high | Q56.1814, Q56.1816 to Q56.1818 |
| TSHO18S06 | Attack cases and the second model | test | `secrets`, `auction-model`, `hostile`, `speed`: the five KPIs; the model without reading `auction.ts` | opus, high | opus, high | all |
| TSHO18S07 | Independent review | review | findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO18S07` | opus, high | opus, high | all |
| TSHO18S08 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
