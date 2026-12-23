# TADSS11b · Discover, connect, identity, disconnect

- Mark: needs TADK and TADH. Exactly: `sendDiscovery`, `signedInAccounts`, `ADS_PLATFORMS`, the connectors `google_ads` and so on
  (TADH). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over
  this brief.
- Requirements: Q41.1120, Q41.1121, Q41.1123. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1120 Q41.1121
  Q41.1123`

## Outcome

A tenant can find and connect an advertising account and Page it can prove it may use, and leave again without campaigns running on.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/accounts/{rows,routes,life}.ts, core/send.ts, sync/pages.ts, transport/discovery.ts
- packages/server/src/connectors/store.ts (`readConnection`)

## Owns

- packages/server/src/advertising/accounts/{discover,connect,identity,disconnect}.ts
- packages/server/test/advertising/accounts/{discover,connect,identity,disconnect}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `discover.ts` is the only caller of `sendDiscovery`; pages by `readPages`; TikTok adds `signedInAccounts`. `inUse` only says "not
  free". A `TypeError` of the door is our mistake, not the tenant's.
- `connect.ts` reads the account itself (`getAccount`), never the input's name, currency or zone; LinkedIn's zone is `UTC`; refusals
  `account_in_use`, `not_usable`, `currency_unknown`. `getAccount` with `cap: null` says nothing about spending and is stored as "no
  cap known". The first structure read is made due, not awaited.
- `disconnect.ts`: writes the safety changes with `stopIn` (TADSS15b), closes only when no campaign of ours may be active and
  nothing is in flight: `routeClaims` before the closing commit, `releaseRoutes` with those claims after it (TADSS11a); at
  `lost_access` at once, with the names of the campaigns to pause by hand.
- A connected account without its platform's feature key: `feature_off`.
- `connect` and `disconnect` leave `advertising.account.changed` in their commit (`accountEvent`, TADSS11a).
- `readPages`: after a throw you have the last cursor but no new count of pages: count your calls of `take`, or the end at 5,000
  pages does not hold over failed runs. `too_large` raises the alarm here.

## Done when

- per platform a discovery with an empty first page and a same cursor
- connect: another tenant's connection, a connection of another platform, an account the connection cannot see, twice, two tenants
  at once
- disconnect with 0, 1 and 3 active campaigns and with access lost; a reconnect between the closing commit and the release keeps its
  route
- two connects of one tenant at once, both orders
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/accounts/discover.test.ts
  packages/server/test/advertising/accounts/connect.test.ts packages/server/test/advertising/accounts/identity.test.ts
  packages/server/test/advertising/accounts/disconnect.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS11b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS11b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Procedures (TADSS25c), managed accounts (TADM).

## Review

By an agent that did not see the work, on Opus at high effort. Connect an account you may not use. A reviewer does not run the full
`pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS11b | second look at connecting and leaving an account (tenant isolation: routes) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS11b'` |
```
