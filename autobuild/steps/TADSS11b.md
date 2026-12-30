# TADSS11b · Discover, connect, disconnect

- Mark: needs TADK and TADH. Exactly: `sendDiscovery`, `signedInAccounts`, `ADS_PLATFORMS`, the connectors `google_ads` and so on
  (TADH). Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over
  this brief.
- Requirements: Q41.1120, Q41.1123. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1120 Q41.1123`

## Outcome

A tenant can find and connect an advertising account it can prove it may use, and leave again without campaigns running on.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A, points 3, 7, 10
- packages/server/src/advertising/accounts/{rows,routes,life}.ts, core/send.ts, sync/pages.ts, transport/discovery.ts
- packages/server/src/connectors/store.ts (`readConnection`)

## Owns

- packages/server/src/advertising/accounts/{discover,connect,disconnect}.ts
- packages/server/test/advertising/accounts/{discover,connect,disconnect}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `discover.ts` is the only caller of `sendDiscovery`; pages by `readPages`; TikTok adds `signedInAccounts`. `inUse` only says "not
  free". A `TypeError` of the door is our mistake, not the tenant's.
- `connect.ts` reads the account itself (`getAccount`), never the input's name, currency or zone; LinkedIn's zone is `UTC`; refusals
  `account_in_use`, `not_usable`, `currency_unknown`. `getAccount` with `cap: null` says nothing about spending and is stored as "no
  cap known". **`structure` and `figures` are both made due now**, not awaited: a connected account that was never read stops every
  raise of the tenant with `no_figures` (TADK), so its reads come before those of the other accounts.
- `disconnect.ts`: writes the safety changes with `stopIn` (TADSS15b), closes only when no campaign of ours may be active and
  nothing is in flight: `routeClaims` before the closing commit, `releaseRoutes` with those claims after it (TADSS11a); at
  `lost_access` at once, with the names of the campaigns to pause by hand.
- A connected account without its platform's feature key: `feature_off`.
- `connect` and `disconnect` leave `advertising.account.changed` in their commit (`accountEvent`, TADSS11a).
- `readPages`: after a throw you have the last cursor but no new count of pages: count your calls of `take`, or the end at 5,000
  pages does not hold over failed runs. `too_large` raises the alarm here.
- Of Part A only this is here: an error of a read passes the binding's `onError` inside `readWire`
  (`autobuild/steps/TADS-part-a.md`, A, points 3 and 7), and the giving back of the identity's route covers Meta, TikTok and
  LinkedIn (point 10; `releaseRoutes` does it).

**From the finished steps (23 December 2026, chain C):**

- Every `commit` passed to `withRoute` takes `lockSettings` first (TADSS11a): the clean-up after a lost answer reads under the tenant's lock and waits for that commit, so without it the protection of attack case A1-25 does not hold. Test it here too.
- A reconnect that calls `setAccountStatus` itself holds both routes, `account` and Page, first (review of TADSS11a).
- The commit that writes a connected account calls openLimit after the insert; after that commit budgetShareChanged(db) is called, whether or not it is the tenant's first account: it gives an only account all, once, and writes nothing else while the total is the same. Never rescaleLimits in the commit of the account: the months and the funding would be locked after it, and limitRates asked before the insert lacks its currency. If the process ends in between, the limit stays 0 until the next call. In locks.test.ts name ads_limits as "beside" for this path. (Review of TADSS00.)

**Replan of 25 December 2026** (it wins over the lines above):

- The currency of an account comes from `getAccount` and is asked with `isCurrency` before the row is written: `currency_unknown`, also
  for a managed account (`registerManagedAccount` of the free half gets the same check if it lacks it).
- `ads_accounts` stands in `packages/server/src/connectors/uses.ts` (every table with a `connection_id`, new in `main`): a connection in
  use cannot be removed unseen.
- **From the review of the merge** (25 December 2026): a closed connected account keeps its `connection_id` and is never deleted, so it would pin its connection for good once `connections.remove` asks `connectionUses`. Closed accounts must not count as a use; a live one must. Test both.

## Done when

- an account in a currency nobody knows is refused, connected and managed, and leaves no route
- connecting makes both kinds due at once
- per platform a discovery with an empty first page and a same cursor
- connect: another tenant's connection, a connection of another platform, an account the connection cannot see, twice, two tenants
  at once
- disconnect with 0, 1 and 3 active campaigns and with access lost; a reconnect between the closing commit and the release keeps its
  route
- two connects of one tenant at once, both orders
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/accounts/discover.test.ts
  packages/server/test/advertising/accounts/connect.test.ts packages/server/test/advertising/accounts/disconnect.test.ts` passes,
  and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS11b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Identity (TADSS11c). Procedures (TADSS25c), managed accounts (TADM).

## Review

By an agent that did not see the work, on Fable at high effort. Connect an account you may not use. A reviewer does not run the full
`pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: connecting and leaving an account (tenant isolation: routes). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS11b | second look at connecting and leaving an account (tenant isolation: routes) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS11b'` |
```
