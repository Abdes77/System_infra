# Review of TSHO18S04 · Auctions and states

Four small things found and fixed; none in the auction or state rules themselves.

## Found and changed

1. **Low, correctness** (`packages/market/src/auction.ts`): `checkAuctionPlan` took a list of rows whose `length` is no whole number (only a proxy can give one) and answered `ok` with no row read. It now answers `not_readable` at `steps.rows`. Test added.
2. **Low, correctness** (`packages/market/src/auction.ts`): the name of an unknown member was cut at 40 code units, which could leave half a character in the path of an issue. It is now cut by characters, as `parse.ts` does. Test added.
3. **Low, tests**: added the order "both cancel" before "done by time after the hand-over"; a receipt before `handed_over`, also with a deleted seller; a row's `from` at the largest amount and one above. All passed without a change to the code.
4. **Trivial** (`docs/DECISIONS.md`): the step's two lines lacked the `- ` of the list, so they would have been shown as part of the line above. Wording unchanged.

## Checked, no change needed

- `nextBid`, `checkBid` (order of the codes, `now` and amounts that are no whole numbers), `auctionEnd`, `auctionResult`, `shownState`, `resumed` and the spans of the plan, line by line against the brief. The signatures match its interfaces.
- `MARKET_MOVES` and the hand-written second table in the test, each row against the brief.
- `dealState` against its five rules. The builder's deviation is right: with a buyer who said `received` and is not active, the brief to the letter turns `done` into `cancelled` 14 days after the seller's `cancel`, which its own "Done when" forbids. S05 and the SQL must repeat this exception.
- Known limit, from the brief's own rule: a `no_answer` against a side that is not active is worked out from `active`, so it can go back to `agreed` if that side becomes active again and had spoken before. That is not time alone; the caller has to store the end when it is reached, as the comment of `canMove` says ends move nothing more.
- No file outside "Owns" changed except `docs/DECISIONS.md` and the build's own files. No path on the not-allowed list was touched, by the builder or by me. No frozen contract file changed. Nothing was copied from elsewhere, so no `THIRD_PARTY.md` row is needed.

## Commands

- `pnpm test packages/market/test`: 13 files, 642 tests passed (includes surface, size, words and imports).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. No whole `pnpm verify`, as the brief says.
