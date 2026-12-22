# TADKS12 · `guardChanges`

## Outcome

The spending guard answers for each change whether it may be sent. It refuses whatever could pass the
account's limit, the budget or the money received, never stops a pause, and gives the same bytes for
the same input. No person approves changes in this product, so this function is the brake.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 318 to 340 and 374 to 461 (Q41.113 to Q41.122); 681 to 732
- docs/design/part-41.md lines 221 to 227 and 1939 to 2032 (where 4.3 says a lowering is never refused
  for money, the spec is stricter: Q41.120, last line of `set_budget`)
- packages/ads/src/spend.ts, src/funds.ts, src/item.ts, src/guard.ts, test/run/guard.ts;
  autobuild/reports/TADKS11.md, the line `Provides:`

## Owns

- packages/ads/src/guard.ts, src/index.ts, test/guard.test.ts, test/guard-order.test.ts,
  test/exports.test.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- packages/ads/test/fixtures/**/*.json except as TADK-common.md allows

## Interfaces

- `guardChanges(input): GuardVerdict[]`, signature of design 14.5; one verdict per change, in order.
- Internal and shared with TADKS13 and TADKS14, named under `Provides:`: `tooOld(account)` (Q41.118,
  `no_figures`), whether a change is raising (Q41.120), the four caps and the funds for a given state
  (`largestBudget` asks exactly these).
- The guard finds items by id or by `planKey`; it never computes a key again.
- Raising is asked with one function for `set_budget` and `set_end_day`: also when the cost in a range is
  higher after the change (Q41.120). At Google that catches an end day moved nearer; such a change is no
  lowering for rules 1, 2 and 5. In state B at Google an end day in flight counts like a budget
  (also with `endDayMoved` on the item: what is in flight is not yet confirmed).
- Each allowed change counts from then on both as applied and as not applied, the higher per range.

## Done when

- every guard case passes, whole verdicts compared: `node autobuild/steps/tadk-checks.mjs run guard`;
  `... spot guard spend`,
  `... signatures guardChanges` and `... exports TADKS12` pass
- on at least 2,000 generated inputs: shuffling `accounts`, `items`, `days`, `spend`, `edits`,
  `inFlight` and `approved` gives the same bytes; deep-frozen input is accepted and unchanged; nothing
  throws, also when single values are replaced by broken ones of the declared type
- on generated lists with at most one budget change per item and none in flight, whenever a raise was
  allowed: for **every subset** of the allowed changes, each applied with `itemAfter` or not applied,
  `worstCase` is within every limit, and so are the figures in the verdict of the last allowed raise.
  (Not "with them in flight": Q41.119 judges an allowed change by before and after, and Q41.113 counts
  a budget in flight far higher, E5 48,800 against 36,400. What that means for the next change is what
  the fixed cases and KAD1 test.)
- with every account malformed, every `set_status` `paused` of an item of ours is still `allowed`
- the median time for 6 accounts of 20 items, 35 days and 10 changes stands in the report (`Speed: `;
  the target of Q41.132 is 5 ms); `... kept spend item guard watch` pass
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- The watchdog, budgets, `fundedUntil`; the claim and the journal (track TADS).

**Fable owed**: independent review of the guard (money): each rule's order, what counts while judging, and
an attempt to get two changes allowed that together pass a limit.
