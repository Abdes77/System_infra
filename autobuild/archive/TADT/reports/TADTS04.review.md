TADTS04 · review: one medium and one minor problem found, both repaired

## Found and changed

1. **Medium: a wrong path could make the whole account list look empty.** In the list by stages `listAccounts` passed over every answer of class `notFound`. That class also holds 40007, which TikTok's page of return codes gives for "a deprecated URL" as well. If `/advertiser/info/` answered 40007, every account would be dropped without an error. `docs/DECISIONS.md`, `docs/HUMAN_TODO.md` and `WIRE_NOTES` already say that only 40300 and 40301 are passed over; the code now does that. 40007 was added to the codes that end the list as an error in `test/accounts.test.ts`.
2. **Minor: a fixture claimed more than the page says.** `listAccounts/answer-assets-empty.json` was `confirmed: true` with `total_page: 0`; the page does not say what an empty list has. It is `confirmed: false` with the reason now, as `answer-centers-none.json` already was.

Changed files: `packages/ads-wire-tiktok/src/accounts.ts`, `packages/ads-wire-tiktok/test/accounts.test.ts`, `packages/ads-wire-tiktok/test/fixtures/listAccounts/answer-assets-empty.json`. No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. No test was loosened. Nothing was copied from elsewhere.

## Checked without a finding

- TikTok's pages, fetched again today: the six of the brief and the enumerations (1737174886619138). For the return codes (1737172488964097) the builder's saved copy was used. Paths, parameters, page sizes, the keys `identity_list` and `advertiser_account_list`, the statuses and roles agree with fixtures and code.
- The stages by hand, by reading code and tests: an empty first Business Center, a full page, a last page, more than 50 Business Centers, an empty page in the middle. Each ends at `nextCursor: null`; a cursor holds at most 50 ids per part.
- `usable` for all 13 statuses, the 4 display statuses, unknown, null and missing ones, and for the roles.
- `fields` is always sent to `/advertiser/info/`. The firm and people of the balance list come out in no value, raw row or error.
- Identity texts: both ways, malformed ones refused.
- The deviation for `CUSTOMIZED_USER` (`can_push_video` and `available_status` not read) is right: the page limits both fields to `TT_USER` and `BC_AUTH_TT`.
- `src/paging.ts` lies outside "Owns", but it is small, needed by all three lists and reported.

## Commands (after the changes)

- `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`: clean.
- `pnpm test packages/ads-wire-tiktok`: 20 files, 753 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says. The builder's full run is older than these changes.
