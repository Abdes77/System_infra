# TADTS09 review · Status, budget, end day and bid

One problem in the code and one weak test, both repaired. No answer was found that reads as a stop TikTok did not make.

## Found and changed

1. **Should (correctness), `setBid`.** An answer that gave the amount back beside an `optimization_goal` the amount is not for was a
   success: `bid_price` 1.5 with `TRAFFIC_LANDING_PAGE_VIEW`, or `conversion_bid_price` 12 with `CLICK`. Doc 1843314894279682 calls each
   amount valid only with certain goals, so there it has no effect, as with another `bid_type`. Such an answer is now `unknown`
   (`answer_differs`, `optimization_goal`). Allowed are `CLICK` for `bid_price`, and for `conversion_bid_price` the four goals of the page and
   `LEAD_GENERATION`, with which our lead forms are created. A goal that is not stated changes nothing.
   Files: `src/change.ts`, `src/notes.ts` (setBid), fixture `setBid/error-other-goal.json`, two additions in `test/change.test.ts`, one
   line `TADTS09 review:` in `docs/DECISIONS.md`.
2. **Minor (honest tests).** "is not success when the id is stated twice with different statuses" returned at once for ads and so
   passed without asserting anything. It now runs for campaigns and ad groups only; ads have one status for all.

`autobuild/FABLE_OWED.md` has the one line the brief asks for. No frozen contract file changed.

## Checked

- TikTok's six pages were fetched again (the same text as the builder's copies) and compared with the fixtures and the code: paths, body
  keys, the three forms of a status answer, the empty `data` of the ad group budget, the returned campaign and ad group.
- The stop: 1,202,688 made-up answers to `setStatus` (three kinds, three statuses; our id, another, longer, as a number, null or missing;
  every status; 58 forms of `error_list`; codes 0, 40002 and "0"; HTTP 200 and 500), compared with a rule written separately from the
  brief: no difference. 1,944 were successes, each with code 0, our id listed, no other status stated and no failure listed. Eight
  malformed bodies, among them an id in exponent form and `data` inside `data`: none was a success.
- By the brief and Q41.911, an answer that lists our id and states no status at all is a success. The pages always show a status.
- Budget, end day, bid: values, types and the extra keys that make `unknown`; refusals; exact body keys; ids of 19 digits as numbers.
- Nothing was copied, no secret, no scope of another step.

## Commands

- `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0, before a last rewrap of one text line in `src/notes.ts`; the phase
  `typecheck` below ran after it.
- `pnpm test packages/ads-wire-tiktok`: 33 files, 1,500 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
- The full `pnpm verify` was not run, as the brief says for the reviewer. The builder's full run is older than these changes.
