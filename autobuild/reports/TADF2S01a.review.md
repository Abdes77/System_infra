# Review of TADF2S01a

One problem fixed, one point left open for a later step. No fault in the 134 cases that were there.

## Found and changed

1. **Minor: a settled choice had no case.** `docs/DECISIONS.md` and point 3 of the step's report say that a legal name that is too long is refused in a connected account only after `dsa_read:1`. `order.json` had only the managed case, where nothing is sent, so S09b could have built the connected one either way. Added `create_ad_group.connected_name_513` (`dsa_read:1`, then `failed`, `dsa_name_too_long`), its id in the list of `order.test.ts`, and a check that its name has the same 513 characters. The file now has 135 cases; the step's report still says 134.

## Left open

2. **Minor: a new ad set beside ad sets without an end day, when the change names a day** (point 8 of the step's report). Q41.1546.5 can be read as `end_day_unknown` or as the day of the change. Neither reading lets the ad set run without an end. No case was added, because a wrong one would block S09b; TADF2S09a (`P/end-days.ts`) or TADF2S09b has to settle it.

## Checked

- Every case of `order.json` was read against Q41.1545 to Q41.1551, Q41.1552.1, Q41.1553.4 and Q41.1554, the stricter rules for the limit in the brief, and the briefs of S01c, S04d, S09a, S09b and S10.
- Steps worked out from the spec first and then compared, all equal: names missing in a managed account; names read 61 seconds before; one name in a connected account; video failed once; video at 3 hours; start of a managed campaign; three ad sets with one archived between two runs; first limit that starts anew at once and at 14 minutes; limit not visible for 16 minutes; share fallen to 50 with 150 more spent.
- Each case the table of the brief asks for is there.
- Answers, error classes and codes against `packages/ads-wire-meta/src` (`errors.ts`, `change.ts`, `accounts.ts`, `ad.ts`, `ad-group.ts`, `targeting.ts`, `media.ts`) and its fixtures: ids returned, `17/1885172` as `quota`, rounding in TWD, the ids each request names.
- The tests: they assert the order, keys, `after`, `raises`, names, times and the amounts of the limit; none is empty. What the names in `dsa_check` and the days in `check_end_days` say is checked by no test; I read those by hand.
- No code of the binding, no copied file, no secret, no change outside the step's paths. No frozen contract file changed.

## Commands, after the change

- `tadf2-checks.mjs tests .../cases/order.test.ts`: ok, 863 passed. `free`, `untouched`, `types`, `scope TADF2S01a`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again: only files below `PT` changed (`TADF2-common.md`, section 3). The builder's full run is therefore older than this change, and `fullrun TADF2S01a` said so before this report existed.
