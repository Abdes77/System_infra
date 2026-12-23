# TADSS11a · Account rows and managed accounts

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1122, Q41.1123. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1122 Q41.1123`

## Outcome

Accounts are read, registered for the managed way, and moved through their life in one place, and an account of a platform is held
by one tenant even when a process dies half way.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A, point 10
- packages/db/migrations/platform/4119_ads_routes.sql (the functions' comments), packages/db/migrations/tenant/4110_ads_accounts.sql
- packages/server/src/schedule/calendly.ts (a route claimed around a tenant commit, and given back)
- packages/server/src/connectors/store.ts lines 90 to 140
- packages/server/src/advertising/wire.ts (`AdsPlatform`)
- packages/server/test/advertising/attacks/{cases.ts,routes.json}

## Owns

- packages/server/src/advertising/accounts/{rows,routes,managed,life}.ts
- packages/server/test/advertising/accounts/{rows,routes,managed,life}.test.ts
- packages/server/test/advertising/support.ts (a tenant with accounts for this and later tests)

## Do not change

- `accounts/{discover,connect,disconnect}.ts` (TADSS11b), `identity.ts` (TADSS11c).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `rows.ts`: `AdsAccountRow` (all columns, camel case, money as numbers, dates as text), `readAccount(db, id)`, `readAccounts(db, {
  closed? })`, `lockAccounts(tx, ids)` in order of id. Another tenant's id: null.
- `routes.ts`: `withRoute(db, { platform, kind, externalId, accountId }, commit)`: claims with a new claim id and `adsNow()`, runs
  `commit`. **A commit whose answer was lost throws too, and its row may exist.** So after a throw it first reads the tenant's rows
  for that platform and external id. The answer was `new`, the read succeeded and no row may keep the route (next point but one):
  releases with **its own** claim id (a second click of the same tenant has replaced it, then nothing goes). There is a row, or the
  read fails: the route stays, and `tidyRoutes` decides later. It was `held`: leaves the route, and puts it back on the account id
  of the tenant's own row when there is one. `taken`: `AccountInUse`, which names nobody. A crash leaves a route of the same tenant:
  harmless to it, cleared by `tidyRoutes`.
- `tidyRoutes(db, { now, namedAs })`, which TADSS20a calls daily, works both ways and answers `{ lost: accountId[] }`. A route
  claimed over an hour ago that no row of the tenant may keep (next point) is released, by its claim id; a route with the wrong
  account id is put right, never released. An account that is not closed and holds no route (`account`, and `page` when it has one)
  claims it again; `taken`: its id is in `lost`, and TADSS20a raises the alarm. **Never claimed back, and never in `lost`: the route
  `page` of a managed account** (a missing one means the Page was given up; only TADM claims it anew) **and any route of an account
  in `lost_access`** (staff may have given it up). A route that is kept only for a closed managed account and lacks `kept_closed`
  gets it. It ends with `ads_routes_clear`.
- **Routes at the end of an account** (settled by the chain session, TADM Q41.1251 corrected; one DECISIONS line): `routeClaims(db,
  accountId)` reads the claim ids of that account's routes **before** the closing commit, and `releaseRoutes(db, { accountId,
  claims, now })` runs after it, with only those claim ids and never one it looks up: a reconnect, or a second account taking the
  Page in between, has put a new claim id, and nothing happens to it. The rule: a **connected** account gives its route `account`
  back, unless the tenant has or had the same platform account as a managed one; a **managed** one never does, so nobody else can
  connect it, and its route is marked instead (`ads_route_remove` with `p_keep`), as is a connected one's that stays for that
  reason; the route `page` goes back for both, **last**, unless another account of this tenant that is not closed uses the Page.
  TADI later puts its last read of leads before the Page's route: keep that one place. `tidyRoutes` follows the same rule: a closed
  managed account keeps its route `account`.
- **Time in the tests**: `now` stays the real one (the functions refuse another); the hour, the 2 minutes and the 100 days are
  tested by moving `claimed_at` and `released_at` back as the migrator, or in a scratch database with the row of `ads_test_clock`
  (contract section 4).
- `managed.ts`: `registerManagedAccount(db, actor, input)` (differs from the spec's `(tx, input)`: TADSS07a says why).
  `input.accountId` is **given** (a `newId()` of the caller): TADM claims the Page's route for the account before its row exists.
  The same id a second time with the same values answers the row that is there; with other values it is refused; without an id one
  is made. `parentExternalId` is optional. Refused: a `connectionId`, a second managed account of the platform that is not closed, a
  currency other than the tenant's budget currency when one is set, a route held elsewhere, an unknown zone, digits of a currency
  `@erp/money` does not know. The row starts `requested` or `active` as given; its limit row is not made here.
- `life.ts`: `setAccountStatus(tx, { accountId, to, needs?, by, now })` works **inside the caller's transaction**, also one of the
  staff app, and answers the row before and after, or null when another was first; it is the only writer of `status` and sets
  `closed_at` from its `now`, null for any status but `closed`; along Q41.1123 and also `requested → closed`. `setManagedFacts(tx, {
  accountId, identityId?, usable?, payable?, openedAt?, now })` is the one way to set these on a managed row; the Page's route is
  claimed before, with `withRoute`. Both leave the audit row and event to the caller's `commitChange` (`accountEvent(…)` makes the
  event). `noteAccessError(db, actor, { accountId, class, now })`: the second `auth` or `permission` within 10 minutes
  (`access_error_at` holds the first; nothing else does), or `sign_in_again` at once: `lost_access` with `needs = 'sign_in'`; an
  answer that worked clears both. `closed` is final. The notification is TADSS27's: `life.ts` emits `advertising.account.changed {
  accountId, status, needs }`; every activation (also of a row registered as `active`) and every closing leaves it in its own
  commit, because TADA listens.
- The tenant's lock is `lockSettings` of `core/settings.ts` (TADSS12a).
- **An identity belongs to one tenant at Meta, TikTok and LinkedIn alike** (Q41.1519, 10; differs from Q41.1121, which says Meta
  only): an agency's sign-in lists the Pages of several customers. The route `page` is claimed, looked for and given back at all
  three with the text of `namedAs(identity)` of the platform, handed in as a function (default: the id itself; several texts joined
  by `~`), so that two spellings of one identity collide. Everything said of the `page` above holds for each.
- **`active` needs an `external_id`** (review of TADSS03a: the table accepts a row without one, and the unique indexes then see no
  collision). `setAccountStatus` and every function that writes an account refuse `active` without it.

**From the finished steps (23 December 2026, chain C):**

- `openLimit` gives a new account 0. After it, for a tenant's first account, call `rescaleLimits` with the `freeMinor` of `budgetTotal`, so that the account gets the whole budget.
- Signatures as built stand in autobuild/reports/TADSS12a.md under `Provides:`.

## Done when

- `active` without an `external_id` is refused, for a new row and for a change of status
- two tenants with two spellings of one identity at TikTok and at LinkedIn: one gets it, given back at the end of the account;
  `closed_at` at every closing; `tidyRoutes` claims back neither the `page` of a managed account nor anything of an account in
  `lost_access`; `advertising.account.changed` once for a row registered `active`, an activation and a closing
- `routes.test.ts`: two tenants at once in a loop of 50, one holder each time; the commit throws: the route is released, and free
  for another tenant after 2 minutes; the route was ours before: it stays; two registrations of one tenant at once, in both orders
  of their commits, end with one row and its route; `tidyRoutes` beside a new claim of the same key; a stop between claim and
  commit: the same tenant can register again, another cannot until it is tidied (contract section 4 says how a kill is tested)
- **a fault seam that throws after the commit**: the row exists and the route stays; the same with the read after it failing;
  `tidyRoutes`: an open account without a route gets it back, and is in `lost` when another tenant has it
- `releaseRoutes`: connected closed: `account` goes; between the closing commit and the release a reconnect of the same account, and
  a second account taking the Page: both keep their route; managed closed: `account` stays with `kept_closed`, also after
  `tidyRoutes`, and another tenant cannot connect it; the same tenant connects its closed managed account and closes it again: the
  route stays; `page` goes for both; `page` stays while a second account of the tenant uses it
- `managed.test.ts`: every refusal; an id given, given again, none
- `life.test.ts`: every transition of Q41.1123 and every other one refused; two errors 9 and 11 minutes apart; `rows.test.ts`:
  tenant B reads none
- the attack cases of group `routes` that need no platform are run; `free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/accounts/rows.test.ts
  packages/server/test/advertising/accounts/routes.test.ts packages/server/test/advertising/accounts/managed.test.ts
  packages/server/test/advertising/accounts/life.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS11a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS11a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Everything that asks a platform (TADSS11b); closing with pauses (TADSS11b).

## Review

By an agent that did not see the work, on Opus at high effort. Take a route over: by timing, by a crash, by a case or space in the
external id, by a second registration. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS11a | second look at `accounts/` (one account, one tenant); the identities of TikTok and LinkedIn (independent review done on Opus at high) | `git log --oneline --grep '^TADSS11a'` |
```
