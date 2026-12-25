# TADGS10 · review

No changes needed.

## What the brief asks the reviewer

- **Can a budget request change another budget, or one in another account?** No. Both names are made from the id of the input and `ctx.accountId`; the campaign is tied to the
  same budget. Budget part `0`, `ad_group` and broken ids throw. `accountOf` gives the context's account for every request the tests build. No `partialFailure` is sent, so it
  is all or nothing. A shared budget changes for all its campaigns: written in the builder's report for `WIRE_NOTES` (look at `sharedBudgetId` first) and, without
  that member's name, in the comment above `setBudget`.
- **Is the amount right for 0, 2 and 3 digits?** Yes: 6000 yen, 62.35 USD and 12.345 dinars match the fixtures, and the unit test adds the smallest amount of each. 0, below
  0, fractions, `NaN`, texts and unsafe numbers throw.
- **Is a pause or removal reported done when the answer does not say so?** No. Success needs the name of the changed object, with this account, collection and number, at its
  place. An empty, short, foreign or reordered answer, or an error beside the name, gives an error with outcome `unknown`.
- **Can an error of one keyword land on another?** Not by our counting: indexes count the sent texts and are mapped back. When the number of results differs from the number
  sent, no result is trusted. An error without a usable index is never passed over: the texts without a result are `unknown`, or the whole answer is. The JSON of a partial
  failure is not confirmed by a page (fixtures with `confirmed: false`), so this rests on the index meaning what the research document says.
- **Can a bid change drop the ceiling without saying so?** Only when the caller says `maxClickMinor: null`, which means "no limit" in the contract; a missing member throws.
  A ceiling or target the strategy cannot hold is refused (`bid_not_supported`). A change of strategy does not carry the old ceiling over; the builder's report says so for
  `WIRE_NOTES`.

## Also checked

- All six fixture folders against the code, section 6 and OP3, OP12, OP14, OP19 of the research document. No fixture or test tool changed; no page of Google was opened.
- `setStatus`, `setEndDay` and `setBid` go through `googleAds:mutate`; the research document lists the single services (`campaigns:mutate` and others). It also says the
  same operations work inside `googleAds:mutate`, and the fixtures have that form.
- Tests: whole requests and answers are compared. The generated test puts the number of the input into Google's ids and messages, so a shifted one is seen. For excluded
  keywords only errors can be compared, because the contract has no id there.
- Scope: only the four owned files, `docs/DECISIONS.md` and the report. `autobuild/state.json` is the orchestrator's.

## Known and left

- Small: a keyword such as `customers/5` makes `accountOf` throw, so the whole list would not be sent, instead of an error for that text alone. I reproduced it. Nothing wrong
  leaves the server. The cause is in `src/account-of.ts`, which this step does not own; the builder's report names it, but `autobuild/FINDINGS.md` has no entry.
- OP3 (setting the budget the campaign already has) stays open. The research document says never to send the first operation alone; the brief and the notes of the fixtures say
  to do so if a live check shows a refusal. The code sends both, which fits all of them today. This needs a decision if the live check shows a refusal.

## Commands

- `pnpm test packages/ads-wire-google`: 24 files, 2173 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Six small probes of my own (missing ceiling, 7 digits, answers in another form, the keyword above) with a script outside the repository.
- Full `pnpm verify` not run, as the brief tells the reviewer. The builder's log `.tmp/TADGS10.log` ends with `exit 0 in 1545 s`.

Frozen contract files changed by the step: none.
