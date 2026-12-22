# TADSS11a · Account rows and managed accounts

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: TADSS04, TADSS05b, TADSS05c, TADSS10a (after this step), TADSS12a, TADSS15a, TADSS19b, TADSS22a.
- Requirements: Q41.1122, Q41.1123. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1122 Q41.1123`

## Outcome

Accounts are read, registered for the managed way, and moved through their life in one place, and an account of a platform is held
by one tenant even when a process dies half way.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/platform/4115_ads_core.sql (the functions' comments), packages/db/migrations/tenant/4110_ads_accounts.sql
- packages/server/src/schedule/calendly.ts (a route claimed around a tenant commit, and given back)
- packages/server/src/connectors/store.ts lines 90 to 140
- packages/server/src/advertising/wire.ts (`AdsPlatform`)

## Owns

- packages/server/src/advertising/accounts/{rows,routes,managed,life}.ts
- packages/server/test/advertising/accounts/{rows,routes,managed,life}.test.ts
- packages/server/test/advertising/support.ts (a tenant with accounts for this and later tests)

## Do not change

- `accounts/{discover,connect,identity,disconnect}.ts` (TADSS11b).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `rows.ts`: `AdsAccountRow` (all columns, camel case, money as numbers, dates as text), `readAccount(db, id)`, `readAccounts(db, {
  closed? })`, `lockAccounts(tx, ids)` in order of id. Another tenant's id: null.
- `routes.ts`: `withRoute(db, { platform, kind, externalId, accountId }, commit)`: claims, runs `commit`, and gives the route back
  when `commit` throws **and** the route was not this tenant's before; false from the claim: `AccountInUse`, which names nobody. A
  crash in between leaves a route of the same tenant: harmless to it, cleared by TADSS20b through `ads_routes_of`.
- `managed.ts`: `registerManagedAccount(db, actor, input)` (differs from the spec's `(tx, input)`: TADSS07a says why). Refused: a
  `connectionId`, a second managed account of the platform that is not closed, a currency other than the tenant's budget currency
  when one is set, a route held elsewhere, an unknown zone, digits of a currency `@erp/money` does not know. The row starts
  `requested` or `active` as given; its limit row is not made here.
- `life.ts`: `setAccountStatus(db, actor, { accountId, to, needs, now })` along Q41.1123; `noteAccessError(db, actor, { accountId,
  class, now })`: the second `auth` or `permission` within 10 minutes (kept in `needs` and `updated_at` columns the table has, or in
  `stop_cause`: choose and write it down), or `sign_in_again` at once: `lost_access` with `needs = 'sign_in'`; an answer that worked
  clears it. `closed` is final. The notification is TADSS27's: `life.ts` emits `advertising.account.changed { accountId, status,
  needs }`.

## Done when

- `routes.test.ts`: two tenants at once in a loop of 50, one holder each time; the commit throws: the route is free again; the route
  was ours before: it stays; the process is killed between claim and commit (a child process): the same tenant can register again,
  another cannot until it is cleared
- `managed.test.ts`: every refusal
- `life.test.ts`: every transition of Q41.1123 and every other one refused; two errors 9 and 11 minutes apart
- `rows.test.ts`: tenant B reads none
- the attack cases of group `routes` that need no platform are run; `free` passes; `pnpm kpi:k1 --gate` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/accounts` passes, and so do the other commands of the
  plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS11a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Everything that asks a platform (TADSS11b); closing with pauses (TADSS11b).

## Review

By an agent that did not see the work, on Opus at high effort. Take a route over: by timing, by a crash, by a case or space in the
external id, by a second registration. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS11a | second look at `accounts/` (one account, one tenant) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS11a'` |
```
