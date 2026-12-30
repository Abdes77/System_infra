# TSHO18S04 · Auctions and states

## Outcome

Pure functions say what the next bid is, whether a bid counts, when an auction ends, who won, what others may read of it, and which state may follow which, for a listing, an offer, an auction and an agreement. A
database repeats the auction rules in SQL later and is compared with these, so every edge is exact.

## How this step is checked

- `pg_ctlcluster 16 main start` once, then the test files under "Done when" by path (`pnpm test <file>`, no vitest project
  named), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another.
- **Nobody runs a whole `pnpm verify` here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it; the track session runs it
  once, at closing. The report has a line that begins `Verify: exit 0`, which means the step's own tests and the three `--only` runs.
- Neutral words everywhere. In `src` the words `deal`, `contact`, `company`, `companies` may stand neither as an identifier nor as a whole word in a string (check `no-crm-code`; `dealState` is fine).
  No account name, key, private detail or name of an AI model. Choices left to you: a line `Decided: …` in the report.

## Read

- `packages/market/src/docs.ts`, `src/parse.ts`, `src/index.ts`; `packages/market/test/surface.test.ts`

## Owns

`packages/market/src/auction.ts`, `src/states.ts`, `src/index.ts`; `packages/market/test/auction.test.ts`, `test/states.test.ts`, `test/surface.test.ts`.

## Do not change

Any other file of `packages/market`, other packages, `tools/`, `.dependency-cruiser.cjs`.

## Interfaces of `auction.ts` (S05 tests them without reading the file: keep them to the letter)

```ts
type Steps = { kind: 'fixed'; step: number } | { kind: 'table'; rows: readonly { from: number; step: number }[] };
type AuctionState = 'planned' | 'open' | 'closed' | 'cancelled';
interface Auction { state: AuctionState; startsAt: number; endsAt: number; extended: number; start: number; reserve: number | null; steps: Steps; currency: string; high: number | null; bids: number }
nextBid(a: { start: number; high: number | null; steps: Steps }): number
checkAuctionPlan(plan: unknown /* { startsAt, endsAt, start, reserve, steps } */, now: number): { ok: true } | { ok: false; issues: Issue[] }
type BidRefusal = 'not_open' | 'too_late' | 'own_listing' | 'currency' | 'too_low' | 'too_high';
checkBid(a: Auction, bid: { amount: number; currency: string; own: boolean /* the bidder is the seller */ }, now: number): { ok: true; endsAt: number; extended: number; reached: boolean } | { ok: false; code: BidRefusal }
auctionEnd(a: { endsAt: number; extended: number }, bidAt: number): { endsAt: number; extended: number }
auctionResult(a: { high: number | null; reserve: number | null; bids: number }): 'sold' | 'not_reached' | 'no_bids'
shownState(a: Auction): { high: number | null; bids: number; reserve: 'none' | 'reached' | 'not_yet'; endsAt: number }
resumed(a: { endsAt: number }, stoppedMs: number): { endsAt: number }
```

## The rules of an auction (Q56.1811 to Q56.1813)

- Steps: "1 to 12 rows, the first from 0, rising, each step at least 1. `nextBid`: `start` without a bid, else the highest bid and the step of the row it falls in", that is the last row whose `from` is not above the highest bid.
- Plan: "1 hour to 14 days long, start at least 1, reserve null or at least the start, start time not before now and at most 60 days ahead." Both ends of each span are allowed; the largest amount is 1,000,000,000,000; an unknown
  member is `unknown_member`, rows out of order `not_rising`, a value outside its span `out_of_range` (all codes are in `IssueCode`); the input may be anything and never makes it throw.
- `checkBid`, codes in this order of asking: `not_open` (planned, closed, cancelled, before the start), `too_late` (`now >= endsAt`: a bid at the very moment of the end is late), `own_listing`, `currency`, `too_low` (under
  `nextBid`), `too_high` (over 1,000,000,000,000). "The highest bidder may raise his own bid. Above the next step any amount counts as it is."
  Settled: a state `planned` is `not_open` whatever the time: the caller first moves `planned` to `open` by its own clock (say so in the comment and under `For later tracks` in the report); a `now` that is no whole number is `not_open`; an amount that is no whole number of at least 1 is `too_low`, but plus infinity is `too_high`. `reached` is true without a reserve.
- `auctionEnd`: "a bid in the last 120,000 ms moves the end to `bidAt + 120,000` when that is later, at most 60 times; after the 60th the end stays." Exactly 120,000 ms before the end nothing moves and `extended` does not count up.
  A `bidAt` at or after the end changes nothing.
- `auctionResult`: at the reserve is `sold`; without a reserve any bid is `sold`.
- `shownState`: "**the reserve is in no answer of this function**": exactly these four members, `not_yet` also before the first bid when there is a reserve.
- `resumed` lengthens by the time of a stop; a `stoppedMs` that is no whole number above 0 changes nothing.

## The states (Q56.1814)

`MARKET_MOVES` and `canMove(kind, from: string | null, to: string | null, by: 'seller' | 'buyer' | 'time' | 'platform'): boolean`. The kinds are `listing`, `offer`, `auction`, `seller_says`, `buyer_says` (the fourth
table is one half per side; the word the check refuses is not needed). What is not listed is refused, own names such as `constructor` too.

| Kind | Moves |
| --- | --- |
| listing | `live` → `held` (platform), `agreed` (seller, time), `withdrawn` (seller, platform), `ended` (time), `cancelled` (seller, platform); `held` → `live` (platform), `withdrawn` (seller, platform), `cancelled` (seller, platform) |
| offer | `outbid` → `open`, `void` (platform), `expired` (time); `open` → `outbid` (platform), `accepted` (seller; time, when an auction ends), `declined` (seller), `taken_back` (buyer), `expired` (time), `void` (platform, seller) |
| auction | `planned` → `open` (time), `cancelled` (seller, platform); `open` → `closed` (time), `cancelled` (seller, platform) |
| seller_says (by the seller) | null → `handed_over`, `cancel`, `problem`; `handed_over` → `cancel`, `problem`; `cancel` → null, `handed_over`, `problem`; `problem` → null, `handed_over`, `cancel` |
| buyer_says (by the buyer) | null → `received`, `cancel`, `problem`; `cancel` → null, `received`, `problem`; `problem` → null, `received`, `cancel`; `received` is an end |

`dealState(seller, buyer, agreedAt, handedOverAt: number | null, now): { state: 'agreed' | 'handed_over' | 'done' | 'cancelled' | 'disputed'; why: null | 'no_answer' | 'party_gone' }`. A side is `{ says, at, cancelAt, active, quietFrom }` or null
after it was deleted (`at`: the time of its last word, also of one taken back, null when it never said any; `quietFrom`: the last hour in which its workspace was read-only or shut, null when never). Asked in this order:

1. `disputed` when one says `problem`.
2. `cancelled` when both say `cancel` (`why` null); or one does and the other side is null (`party_gone`); or (`no_answer`) one does, `handedOverAt` is null, the other has never said anything (`at` null) **or** is not `active`, at
   least 14 days have passed since that `cancelAt` **and** since the other's `quietFrom` (null: nothing to wait for) **and**, while the other is active, at least 30 days since `agreedAt`. Exactly 14 or 30 days are enough.
3. `done` when the buyer says `received`; or 14 days after `handedOverAt` and after the buyer's `quietFrom`.
4. `handed_over` when `handedOverAt` is set, whatever the seller says now. 5. Else `agreed`.

"One `cancel` alone otherwise changes nothing." `cancelled` and `done` are ends: a caller asks `dealState` first and then moves nothing more; say so in the comment of `canMove`. A day is 86,400,000 ms.

## Done when

- `auction.test.ts`: a table for each function, by hand from the rules above, with each edge at −1, 0 and +1 ms or minor unit: end, last 120,000 ms, 59th to 61st extension, rows of steps, largest amount, spans of the plan; a bid that breaks
  two rules gets the earlier code, for each neighbouring pair; the keys of `shownState` are exactly four and an odd reserve is found nowhere in its answer.
- `states.test.ts`: every pair of states of every kind and every asker against a second table written out by hand (all others false); `dealState`: each line above, each time at −1, 0 and +1 ms, each order of precedence, null sides; and over 10,000 generated
  agreements, no function throws and time alone never leads back from `done` or `cancelled` while nobody speaks.
- `surface.test.ts` names the new exports; `size.test.ts`, `words.test.ts`, `imports.test.ts` still pass.
- The three `--only` runs exit 0; the report has `Verify: exit 0`.

## Out of scope

Who may call what on a server, locks, clocks, news, automatic bidding, the second model of an auction (S05 writes it; write nothing in that direction).
