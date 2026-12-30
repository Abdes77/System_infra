STATUS: DONE

Verify: exit 0 (the step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0; no whole `pnpm verify`, as the brief says).

## Done when
- `auction.test.ts`: a table per function with the edges at -1, 0, +1, neighbouring refusal codes, the four keys of `shownState`. `pnpm test packages/market/test/auction.test.ts`: 88 passed.
- `states.test.ts`: every pair of states of every kind and every asker against a hand-written second table; `dealState` lines, times, precedence and null sides; 10,000 generated agreements for time and 10,000 inputs for throwing. `pnpm test packages/market/test/states.test.ts`: 21 passed.
- `surface.test.ts` names the new exports: 3 passed. `size.test.ts`: 1 passed (33391 bytes of 40000). `words.test.ts`: 2 passed. `imports.test.ts`: 37 passed. The other tests of `packages/market` (docs, fee, lists, match, members, terms, text) pass too.
- typecheck, lint, check: exit 0.

## Choices
- Decided: `checkAuctionPlan` answers `out_of_range` at `startsAt` when `now` is no whole number; `out_of_range` at the first row for a table that does not start at 0; `not_rising` for equal or falling rows; `bad_form` for an unknown kind of steps; `not_readable` for an input that cannot be read; a step and a row's `from` end at 1,000,000,000,000.
- Decided: `MARKET_MOVES` is, per kind, a frozen list of `{ from, to, by }`. New exported types: `Auction`, `AuctionState`, `BidRefusal`, `Steps`, `DealSide`, `DealState`, `MarketMoveKind`, `MarketMover`.
- Existing code: nothing searched; these are the product's own rules.

## For later tracks
- `checkBid` refuses a `planned` auction as `not_open` whatever the time: the caller first moves `planned` to `open` by its own clock.
- `done` and `cancelled` of an agreement are ends: ask `dealState` before any `canMove` of `seller_says` or `buyer_says`.

Deviations: in `dealState`, a side that says `received` counts as having answered, so the other side's unanswered `cancel` does not cancel even when the receiving side is not active. Read to the letter ("never said anything or is not active"), a seller's `cancel` with a buyer's `received` and no hand-over would be `done` first and `cancelled` 14 days later, against the "Done when" that time never leads back from `done`. The case has its own test and a line in `docs/DECISIONS.md`.

Skipped: none.
