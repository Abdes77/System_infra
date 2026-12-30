# TSHO18S05 · Attack cases and the second model of an auction

## Outcome

Four test files measure what this package promises: no marked secret gets through, an auction runs exactly as a model written apart from its code, no input makes a parser throw or crawl, and the two functions a screen calls while
somebody types are quick. What they find is repaired.

## How this step is checked

This step has no review of its own; S06 is its review.

- `pg_ctlcluster 16 main start` once, then the test files under "Done when" by path (`pnpm test <file>`, no vitest project
  named), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, one after another.
- **Nobody runs a whole `pnpm verify` here, neither builder nor reviewer.** These commands replace every line of the rules or the prompt that asks for it; the track session runs it
  once, at closing. The report has a line that begins `Verify: exit 0`, which means the step's own tests and the three `--only` runs.
- No timeout, skip or retry. A test case stays well under 5 s on a busy machine: cut big counts into blocks by seed, with one last case that proves the total. Neutral words, invented names and numbers, no account name, key, private detail or name of
  an AI model. Choices left to you: a line `Decided: …` in the report.

## Read

- `packages/market/src/index.ts`, `src/docs.ts`, `src/form.ts`; `packages/market/test/documents.ts` (the generator of documents)
- **Never `packages/market/src/auction.ts`, `packages/market/test/auction.test.ts`, or the brief, report or diff of S04, before the model is finished** (below). What you need of them is written here.

## Owns

`packages/market/test/secrets.test.ts`, `test/auction-model.ts`, `test/auction-model.test.ts`, `test/hostile.test.ts`, `test/speed.test.ts`, shared helpers under `test/`; for a repair the file of `packages/market/src` at fault, with a
case in its own test file.

## Do not change

`members.test.ts`, `size.test.ts` and the other files the gate protects; existing expectations in the tests of S01 to S04, unless the rule quoted in this brief proves one wrong (say so in the report); other packages, `tools/`, `.dependency-cruiser.cjs`.

## KSHO17, the pure half: `secrets.test.ts`

1,000 generated documents, each with a marked secret, **0 accepted without an issue**. Half of them carry it as an extra member, shared between all four kinds of document, at every depth and place a member can stand (also `__proto__`, inside a `Text`, a fact, `price`,
an address, a profile inside the terms): its parser has to refuse with `unknown_member` or `bad_language`, and no issue may hold the value. The other half are listings that carry it in every free text (each member, each language, facts' labels and values, equipment): `listingTextIssues` has to
name the path. The secret is an identifier of 5 to 17 characters, a telephone number, an e-mail address or a web address, written in 12 ways: as it is; other case; a space between all signs; dashes; dots; slashes; over two words; a line feed
inside (`condition`); full-width digits and letters; Arabic-Indic digits; Devanagari digits; characters without width between. A way that a kind cannot take (a web address with spaces is only promised as `(dot)`) is
left out by name in a table in the test, with the reason. Every way and every place is counted, and the test fails if one was never used.

## KSHO11, the pure half: the second model

`auction-model.ts` is written from the rules below and imports nothing of `src`. It keeps its own state from the first bid to the end, in a shape of your own (for instance the whole list of bids, looked at again each time), not a copy of functions
named like the code's. `auction-model.test.ts` drives both through 10,000 generated auctions: **winner, end, late bid, extension, what is told of the reserve: 0 different**. Bids gather around the end, the last 120,000 ms, the step
and the reserve, at −1, 0 and +1; auctions with over 60 extensions, stops, sellers bidding, wrong currency and amounts over the largest are among them, and each of these is counted.

The code's interface (from `../src/index.ts`): `nextBid({ start, high, steps })`; `checkBid(auction, { amount, currency, own }, now)` → `{ ok: true, endsAt, extended, reached }` or `{ ok: false, code }`, with `auction` = `{ state, startsAt, endsAt, extended, start,
reserve, steps, currency, high, bids }`, `own` true when the bidder is the seller; `auctionEnd({ endsAt, extended }, bidAt)`; `auctionResult({ high, reserve, bids })`; `shownState(auction)`; `resumed({ endsAt }, stoppedMs)` → `{ endsAt }`. After an accepted
bid the caller sets `high`, `bids + 1`, `endsAt`, `extended`; the state goes `open` at the start and `closed` at the end.

The rules:
- Steps are `{ kind: 'fixed'; step }` or `{ kind: 'table'; rows: { from; step }[] }`, 1 to 12 rows, the first from 0, rising. The next bid is `start` without a bid, else the highest bid plus the step of the row it falls in (the last row whose `from`
  is not above it).
- A bid is refused with the first of these that holds: `not_open` (planned, closed, cancelled, before the start), `too_late` (`now >= endsAt`: a bid at the very moment of the end is late), `own_listing`, `currency`, `too_low` (under the next bid), `too_high`
  (over 1,000,000,000,000). The highest bidder may raise his own bid. Above the next bid any amount counts as it is.
- A bid in the last 120,000 ms moves the end to the time of the bid plus 120,000 when that is later, at most 60 times; after the 60th the end stays. Exactly 120,000 ms before the end nothing moves and nothing is counted.
- The result is `no_bids`, `sold` (at or above the reserve, or without one) or `not_reached`; the winner is who gave the highest accepted bid.
- Others read the highest amount, the number of bids, `none`, `reached` or `not_yet` (also before the first bid), the end. The reserve is in no answer: not in `shownState`, not in a refusal.
- A stop of n ms (n above 0) of a running auction moves its end by n.

**Order.** (1) Write model and generator, check the model by hand on ten cases of your own in the test. (2) Write `sha256sum` of `auction-model.ts` into the report. (3) Run both. (4) For a difference find the smallest case and judge it by the
rules above alone. If the model breaks a rule, correct it, still without opening the code, and note why and the new sum. (5) Only when a rule proves the **code** wrong may you open `src/auction.ts`, to repair it with a case in
`auction.test.ts`; from then on the model file does not change any more. The report says `Model: written without reading the code`, the sums, and every difference found. S06 checks the model against the rules line by line.

## `hostile.test.ts`

20,000 generated values of any shape to each of the four parsers: `fast-check`'s `anything` with odd objects, null prototypes, sparse and huge lists, long and broken strings, getters and proxies that throw, cycles, and real documents with one to three members
replaced. The largest input it makes, said in the test: a string or a list of 1,000,000, and 10,000 members in all objects together (more is for the limit on a request's
size, not for a parser). **0 throws, at most 5 ms each.** A value whose first reading is over 5 ms is measured five more times and its best counts, so that a pause of the machine is no failure and slow code is. Besides, by work: ten times the size of a huge list, text or
number of members costs at most 20 times the best CPU time, each reading being enough repeats to
last over 1 ms (a refusal is so quick that a single reading is noise). An issue never holds a value of the input that is no name of a member.

## `speed.test.ts`

`matches` over 100,000 pairs (a mix that fits, fails early and fails late): **200 ms**. `textIssues` on 4,000 characters with 5 identifiers and 3 names, honest and hostile texts: **5 ms**. Targets are never raised. What counts is CPU time (`process.cpuUsage()`), after
a warm-up, the best of up to 15 runs, stopping at the first under the target. Besides, by work: `matches` over 4 times the pairs costs at most 8 times, `textIssues` on 32,000 characters at most 20 times the best of 4,000. Print the readings. Run alone, each reading is at most half its
target, because in a whole run the file shares its worker with others; if not, make the code quicker.

## Done when

- `pnpm test packages/market/test/secrets.test.ts`: 0 of 1,000 accepted without an issue.
- `pnpm test packages/market/test/auction-model.test.ts`: 0 of 10,000 different; the report follows the order above.
- `pnpm test packages/market/test/hostile.test.ts`: 0 throws in 80,000 calls, at most 5 ms each.
- `pnpm test packages/market/test/speed.test.ts`: both targets and both growths; the report has the readings alone.
- For each file a planted fault was tried by hand and found (named in the report, then taken out).
- `text.test.ts` still has at most 2 % false hits after any repair; `pnpm test packages/market` passes.
- The three `--only` runs exit 0; the report has `Verify: exit 0` and the readings of the five KPIs.

## Out of scope

SQL, a database, a KPI tool under `tools/kpi` (other tracks); new behaviour the rules do not ask for.
