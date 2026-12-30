Two faults found and corrected, each with an attack case and a test. No existing test was weakened.

## Corrected

1. **An open account, or a Page in use, could stand without its route (serious, rare).** One tenant asks twice for one route. The
   second request claims and is held up before its commit; the first claims after it, writes its row, and is closed again. Its
   release found no row that keeps the route and gave it back; then the second committed. Its account stood open without a route
   until the daily check, and another tenant could take the account or Page after 2 minutes. Now `withRoute` looks after its commit
   whether the tenant still holds the route, and every release that no row stands against (`releaseRoutes`, `tidyRoutes`, a commit
   that failed) looks at the rows once more; a route that a row keeps and nobody holds is claimed again at once. A failure of the look
   after the commit is logged and does not turn the commit into an error. Attack case A1-27, three tests; with either of the two
   looks taken out, a test fails.
2. **Access came back without the Page (medium).** `noteAccessWorked` asked for the route `account` only. A connected account in
   `lost_access` whose routes staff had given up became active again while another tenant held its Page, or could take it before the
   daily check: it would advertise for a Page whose leads go to somebody else. Now the Page is wanted too: free, it is claimed first;
   with another tenant, the account stays in `lost_access` and claims nothing. A managed account does not claim its Page back, as the
   brief says. Attack case A1-28.

`Provides:` of the builder's report changes in one place: `noteAccessWorked(db, actor, { accountId, now, namedAs })`. `routeSeam.at`
has one more point, `looking`.

## Looked at and found right

- Claim, lost answer, crash, both orders of two commits; the read under the tenant's lock after a throw; release by claim id only.
- `tidyRoutes`: routes are read before rows, only claims over an hour old are touched, a newer claim is never released, nothing of an account
  in `lost_access` and no Page of a managed one is claimed back.
- Ids of another tenant: `readAccount` null, `lockAccounts` leaves them out, the writers answer `not_found`; `AccountInUse` names nobody.
- Audit rows and events hold ids, codes, currency, zone and status; no token and no message of a platform. The log line goes through `scrubError`.
- Locks: `lockSettings`, then accounts; the functions of the limits are only read. It is the order of TADSS12a. No function of the platform schema
  is called inside a transaction of the tenant.
- Tests: they check rows and routes in the database, not mocks.

## Left as it is

- `tidyRoutes`, `putRight`: it puts right a wrong account id of an account that is closed at that very moment, while another request of the
  same tenant for the same route is between claim and commit. Then the route can still be let go under a new row until the next day.
  Claiming again there could take back a Page that staff gave up on purpose, so it was not changed.
- A commit that ends more than 2 minutes after its route was let go can find the route with another tenant. The row stands then, and only `lost`
  of `tidyRoutes` names it.
- For TADSS11b and 11c: an account in `lost_access` whose Page another tenant holds becomes active only once its identity was changed or the Page
  is free, so `setIdentity` must work in `lost_access`. A reconnect that calls `setAccountStatus` itself must hold both routes first.
- For TADSS10b and 14: `noteAccessWorked` wants the `namedAs` of the binding.

## Checks, after the last change

- `pnpm test packages/server/test/advertising`: 16 files, 430 tests passed.
- `tads-checks.mjs tests` with the four files of the step: 83 tests, exit 0.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0.
- `tads-checks.mjs free`, `scope`, `contract`, `attacks --complete`, `attacks --step TADSS11a` (11 asked for), `owed TADSS11a`: exit 0.
- Not run, as ordered: the full `pnpm verify` and `tads-checks.mjs save`.

## Files changed

- packages/server/src/advertising/accounts/routes.ts
- packages/server/src/advertising/accounts/life.ts
- packages/server/test/advertising/accounts/routes.test.ts
- packages/server/test/advertising/accounts/life.test.ts
- packages/server/test/advertising/attacks/routes.json
- packages/server/test/advertising/attacks/cases.test.ts
- docs/DECISIONS.md (two lines at the end)
- autobuild/FABLE_OWED.md (the line of the brief)
- autobuild/reports/TADSS11a.review.md

No frozen contract file changed; no copied file, so no row in `THIRD_PARTY.md`.

## Orchestrator

The code of the step is the code this review left, joined onto TADSS05c; the attack cases became A1-24 to A1-28, because TADSS05c holds A1-22 and A1-23. The full verify ran on it in the main checkout: exit 0, 60,254 tests.
