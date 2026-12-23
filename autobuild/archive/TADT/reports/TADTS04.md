STATUS: DONE

TADTS04 · Accounts and identities

`listAccounts`, `getAccount` and `listIdentities` are built: `src/{accounts,bc-accounts,identities,paging}.ts`, their lines in `src/index.ts`, `src/notes.ts` and `test/open.ts`, 33 fixtures, `test/accounts.test.ts`, `test/identities.test.ts`; six lines in `docs/DECISIONS.md`, two in `docs/HUMAN_TODO.md`.

Verify: exit 0 in 1237 s

(First run, in the background by the brief's script, nothing edited meanwhile: 1428 test files, 51191 tests passed, 0 failed, 46 skipped. No row for `autobuild/FINDINGS.md`.)

## Done when

1. Fixtures, notes, `test/open.ts`.
   - The plan's first four checks (contract hash, package tests, fixture check, behaviour script) were run as written in `autobuild/plan.json`: all four exit 0. `getAccount` has 6 fixtures, `listAccounts` 18, `listIdentities` 9.
2. Each stage has a build and an answer fixture; paging ends.
   - Fixtures per stage: Business Centers, assets, account, and the list with a `managerId`; `TT_USER`, `BC_AUTH_TT`, `CUSTOMIZED_USER`.
   - `test/accounts.test.ts`, "the whole list": three Business Centers (an empty one first, one with 51 accounts, one with exactly 50) come once each, in order, in 1 + 4 + 101 requests, end at `nextCursor: null`, and no cursor comes twice. Also 101 Business Centers over three pages, with at most 50 ids in any part of a cursor.
3. Every account status has its `usable` in a test.
   - The 13 statuses and the 4 display statuses of doc 1737174886619138, an unknown one, null and a missing one; the roles `ADMIN`, `OPERATOR`, `ANALYST`, an unknown one and null.
4. Identity texts go both ways (4 cases); 16 malformed ones are refused with `identity_shape`.
5. The gate's commands.
   - `pnpm --filter @erp/ads-wire-tiktok typecheck`: clean. `pnpm exec biome check packages/ads-wire-tiktok`: `No fixes applied`.
   - `pnpm test packages/ads-wire-tiktok`: `Test Files 20 passed (20)`, `Tests 753 passed (753)`.
   - `node tools/verify.mjs --only typecheck`: `ok in 1.2 s`; `--only lint`: `ok in 4.3 s`; `--only check`: `ok in 67.5 s`.
   - Beyond the brief: a one-off `tsc` over the package's tests was clean.
6. The headings are below.

Not confirmed:
- listAccounts: what `/advertiser/info/` answers for an account that a Business Center lists but the sign-in did not cover. Today every such error but 40300 and 40301 ends the list.
- listAccounts: whether a Business Center still lists a deleted account, and what `total_page` is for an empty list (0 and 1 are read alike).
- listIdentities: what `can_push_video` and `available_status` hold for a custom identity.
- All three stand in `WIRE_NOTES`, and in `docs/HUMAN_TODO.md` as two TADT-5 lines. The matching fixtures (`answer-centers-none`, `answer-account-gone`, `answer-custom`) say `confirmed: false`.

For the chain session:
- `src/paging.ts` is new: `readRows(response, key, page, pageSize)` gives the rows and the next page of any list with `page_info`, `checkPage` refuses page 0 in a cursor. Later lists can use it.
- TADTS13: `parseBcAccounts` with a keyword keeps only rows whose **name** holds it. `readBalance`, which searches by id, builds with the id and parses with `null`, then compares `account.accountId`. The raw balance fields are in `balance`, as TikTok wrote them.
- TADTS08: `readIdentity` returns `{ type, id }`, and for `BC_AUTH_TT` also `bcId`. An identity's id is not checked to be digits, because the page only says "string".
- The same account in two Business Centers comes twice from `listAccounts`, perhaps usable only once. A cursor cannot remember all ids seen, so the caller joins them by `accountId` (usable if any is).
- `getAccount` cannot see that the user may only view an account: `/advertiser/info/` does not state the role. Only `listAccounts` without a `managerId` knows it.
- `docs/research/advertising-wire-tiktok.md` still says that `getAccount` leaves `fields` out. The file is frozen for this step; the decision line corrects it.

Rule 14: no search was made and nothing was copied. The step holds only requests and readers for TikTok's own shapes and small glue; `THIRD_PARTY.md` is unchanged.

Deviations:
- `src/paging.ts` is not among the owned paths. All three operations and every later list need it.
- `can_push_video: false` leaves out only `TT_USER` and `BC_AUTH_TT`, not `CUSTOMIZED_USER` as the brief's sentence reads: the page says the field speaks of those two types only. The same for `available_status`. (DECISIONS)
- In the list by stages an account answered with 40300 or 40301 is passed over; the brief does not speak of this case. (DECISIONS)
- `usable` needs the role `ADMIN` or `OPERATOR`, so an unknown or missing role is not usable either. (DECISIONS)
- Without a `managerId`, an account without `owner_bc_id` gets the Business Center it was found in as `managerId`. (DECISIONS)
- `src/vendor/words.json` has no new line: TikTok's `company` is never read, so its key is not needed here.
- Fixture bodies stand as `body`, not `bodyText`: TikTok writes these ids as text, and `test/support.ts` asks for `bodyText` only where an id is a number. The one numeric id (`payment_portfolio_id`) is tested from raw text in `test/accounts.test.ts`.

Skipped: the live check `node tools/ads/live-tiktok.mjs` (built by TADT2, needs a TikTok account): `docs/HUMAN_TODO.md`, TADT-5.
