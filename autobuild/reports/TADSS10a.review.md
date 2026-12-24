# TADSS10a: review

Independent review on Opus; the reviewer did not see the work being made. Four problems found and fixed, one point left open.

## Found and fixed

1. **Serious (isolation): a closed account went on vouching for what may be another tenant's by now.** `sourcesOf` never looked at the
   status of the account. When a connected account is closed, its routes `account` and `page` are given back, and another tenant may
   connect the same account and Page. The old tenant's closed row, with its `identity_id` and its objects, still answered yes for all of it. Now:
   - a closed connected account: no row vouches, only a route the tenant still holds for it (`page`, `form`), or `recorded`;
   - a closed managed account: objects, assets and report still pass (we hold it for good and its last figures are booked), the identity not;
   - the identity of a closed account passes while its own route is still held, looked up with `routeText`, so that the last read of
     leads (TADI, between the closing commit and the route's return) is not refused.
2. **Medium (misuse): `makeOwned` believed any list, for any tenant and account.** It now takes only the very list that `sourcesOf` answered
   and says no for another tenant or account. A list made by hand, a copy, or a text added later opens nothing. The signature is
   unchanged (a `WeakMap` in the module). This replaces what the builder's report says of `makeOwned` under "For the next steps".
3. **Low (unicode): a lone surrogate in an id** reaches PostgreSQL as U+FFFD, so in the route lookup, which does not compare the text again,
   it could match a route held under another text. Such an id is refused before any lookup, as one with a NUL was.
4. **Low: a label with a NUL or a lone surrogate failed the write**, although the code and docs/DECISIONS.md say that a label may never fail the
   record of a request that was sent. Both characters are dropped from labels.

Each has a test, and there is a new one with 17 other spellings and types of stored ids (case, spaces, line end, `act_`, leading zero,
decomposed accent, Arabic and full-width digits, `%` and `_`, a number, null, a list): all refused.

## Left open

- **Page of an account that is not closed.** Staff may give up the routes of an account in `lost_access`; `noteAccessWorked` (TADSS11a) then
  claims only the route `account` before it makes the account active again, not `page`. Until the daily `tidyRoutes` reports it as `lost`,
  the account's `identity_id` vouches for a Page that another tenant may hold. The same holds for a managed account whose Page was given up without
  clearing `identity_id`. The brief settles that the identity of the row is a source and that no route is asked for what a row explains,
  so it is not changed here. It should be closed where the routes are given up or the account comes back (TADSS11a, TADSS11c, TADM).

## Judged and left as it is

- `recorded` is believed as it stands: only the caller can know where an id came from. TADSS10b must test that nothing of an action or a payload gets in.
- A route is asked for under exactly the text of the id: right. For an open account the row knows the identity in its stored spelling, so nothing
  owned is refused; the route is held for this tenant and account, so nothing foreign is accepted. The one exception is in 1.
- The limit of 200 counts what is asked, repeats included. A request of over 100 ids of two parts is refused at the door: safe, and as the brief says.
- `noteAsset` without a lock, `ours` true, labels cut, `adsNow()` for `ads_route_find`: sound.
- A refusal names only the id that was asked, the same whether it exists elsewhere or nowhere.
- Attack case A2-4: only this case changed in the file, as the brief says; the line in docs/DECISIONS.md is there.
- `THIRD_PARTY.md`: nothing was copied. No frozen contract file changed.

## Checks after the last change

- `tads-checks.mjs tests packages/server/test/advertising/owned.test.ts`: 67 tests, exit 0.
- `pnpm test packages/server/test/advertising`: 17 files, 491 tests, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0. `free`, `scope`, `contract`, `attacks --complete`, `attacks --step TADSS10a`: exit 0.
- Not run, as told: the full `pnpm verify` and `tads-checks.mjs save`.

## Files changed

- packages/server/src/advertising/core/owned.ts
- packages/server/test/advertising/owned.test.ts
- docs/DECISIONS.md (two lines at the end)
- autobuild/FABLE_OWED.md (the line of the brief)
- autobuild/reports/TADSS10a.review.md

## Orchestrator

The code of the step is the code this review left. Added after it, for the full run: `packages/db/test/ads-due.test.ts` (a test of TADSS05a) closes its connections after each test (TADS-F5); no case and no expectation changed, 34 connections at the peak became 12. The full verify ran on all of it: exit 0, 60,321 tests.
