# Review of TAS8S07ar

Verify: exit 0 in 1785 s

Two problems found and repaired, one of them in product code.

## Problems

1. **SHOULD, product: `inbox.leads.list` could hold the id of a lead without naming it.** With `unreadOnly` and a `channel` or `assignee` filter, a page that ends on the limit of rows read (1,000) carries a cursor with the last lead the store returned, also when the filter left that lead out. The id stands in base64url. The page can even be empty, with `grounds` `{}`: an answer made of no record. The exposure is small (an id the user could read at that moment), but it breaks the rule this step proves.
   - Repair: `pageGrounds` in `packages/server/src/assistant/rules/grounds.ts` answers `overflow` when the cursor holds another id than the rows do; `inbox.leads.list` uses it. A `grounds` function may now answer `overflow` for one output (type only, `rules/types.ts`; `run.ts` already allowed it).
   - Tests: `grounds.test.ts` seeds 1,000 older unread leads and asks for the owner's own; the row's case failed before the repair. A unit case is in `rules.test.ts`.
2. **SHOULD, test: the cause in a record's history was never there.** The builder's report says the seed makes "one whose target was removed (a cause in the history)". It removed the target, but the job that empties the link never ran, so no answer held a `cause`, and the part of `records.history` that names it could be deleted without a failure.
   - Repair: the seed applies the delete rules (`applyDeleteRules`) and stops when no link was emptied. With the cause taken out of the grounds by hand, `records.history` now fails.
   - One new case asserts that both answers (the cause, the cursor past the rows shown) are really met, so neither can go missing silently.

The builder's report and its line in `docs/DECISIONS.md` say that no `grounds` changed. That is no longer true; a new line at the end of `docs/DECISIONS.md` says so.

## Checked, no change needed

- By hand on the answers of every row: the ids, the values, the lists that are empty, and every member of an output schema that no answer filled. Beside the two above, no unfilled member can hold a record. The schemas and, where they left a doubt, the handlers of the `none` rows were read (approvals, notifications, comments, files, print, formulas, inbox).
- `formulas.plans` stays `none`. Tried: `id`, a link field and `created_by` compared with a text are refused (`type_mismatch`); an id gets in only as text a builder typed.
- The six exceptions in `EMPTY` are lists of codes, keys or notices; none is there for convenience.
- Leaving link fields unnamed is right where `grounds` has no schema. The test accepts it only as the value of a link field, with the field's target type, in a record that is named. 13 such ids now (16 before: the removed record is named as the cause).
- No class, `about` or `repeat` changed, no frozen file, nothing copied from elsewhere (no `THIRD_PARTY.md` row needed).

## Commands

- `pnpm test packages/server/test/assistant`: 8 files, 220 tests passed, 22.9 s. `grounds.test.ts` alone: 84 tests, 19 to 22 s on this machine (limit 20 to 30 s).
- Faults tried by hand and put back: `records.list` without its first id (the edit also hit `records.search`; both fail), `records.totals` as `none` (fails), `records.history` without its cause (fails).
- `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`: exit 0.
- Full `pnpm verify`, once, as product code changed: exit 0; 1587 files and 62536 tests passed, 26 files and 48 tests skipped. Log `.tmp/verify-TAS8S07ar-review.log`.

## Note on the order of reading

The brief asks to read the builder's report only after forming own findings. I opened it together with the brief, before the diff, by mistake. Its claims were then checked against the code and the data instead of taken over; problem 2 is one that did not hold. Whoever needs a review that did not see the report should know this one did.
