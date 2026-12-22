STATUS: DONE

# TADFS08: Status, budget, end day, bid, cap

In `packages/ads-wire-meta/src/change.ts`: `setStatus`, `setBudget`, `setEndDay`, `setBid`, `setAccountCap`, entered in
`src/registry.ts`; the five names left `code` in `test/conformance/open.json`. Tests: `test/change.test.ts`.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s08` -> `tadf-checks cases s08: ok`
- `node autobuild/steps/tadf-checks.mjs open s08` -> `tadf-checks open s08: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- All fixtures of the five operations pass: `KAD14 meta: 19 of 31 operations complete (61 %)`
- The full verify, run once on the finished code: `verify: ok in 1625.6 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: `tadf-checks.mjs scope TADFS08`, `drift TADFS08` and `package` -> `ok`. The new test file through `tsc` (the package's own
  typecheck covers `src` only): the one error left is the missing node type `Buffer`, which other test files of the package have too.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files: none

Fixture corrections: none

Shared ground changed: none

Deviations: none from the brief. Two choices are in `docs/DECISIONS.md`:
- `setBid` on a campaign takes the cap away for `max_clicks` and for `max_conversions`; both are `LOWEST_COST_WITHOUT_CAP`, as in creating.
- `spentMinor` and `moreMinor` are checked each on its own before they are added, because a negative or broken part can hide in a good sum.

For the reviewer and later steps:
- `setBid` on an ad set does not know the goal. That a cap for a click fits only `sales` and `visits` (which `createAdGroup` enforces)
  is the caller's to check here.
- `setEndDay` does not send or check `campaignId`; the request goes to the ad set and holds only its id.
- `cap-no-action:` runs every build fixture of every built operation, so later operations are covered once they are in the registry.
  The same run shows that `spend_cap` is sent by `setAccountCap` only, a budget by `createCampaign` and `setBudget` only, a bid by
  `createCampaign`, `createAdGroup` and `setBid` only.
- Not confirmed by a page, and marked so in the fixtures: the cap as text (`"23.50"`) in a JSON body, a smallest cap of 0.01 or 1, the
  answer to a change of an ad set or ad, and what `bid_amount` counts.

Skipped: none in this step. The points not confirmed above need the live check that the plan already holds; the brief names no line for
`docs/HUMAN_TODO.md`, so none was added.
