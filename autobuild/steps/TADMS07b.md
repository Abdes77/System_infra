# TADMS07b · TikTok's four calls in the door's table

- Mark: after TADH, TADT. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1212, and of Q41.1233 the list. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1212
  Q41.1233`.

## Outcome

The list of transfers, the list of trades, the closing of an account and the list of linked TikTok accounts pass our manager's door,
for one named account each where they name one, and nothing else does.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.13 6.22 8`
- with `req`: Q41.1212, Q41.1233
- `packages/server/src/advertising/transport/accounts.ts`: `MANAGER_CALLS`, `checkManager` and the reading of ids at TikTok;
  `DISCOVERY_SHARED`; `transport/managed.ts`: `sendManager` (`target`), `isManagerCall`; `transport/reach.ts`;
  `packages/server/test/advertising/transport/{accounts.test.ts,requests.ts}`
- `packages/ads-wire-tiktok/src/transactions.ts` (TADMS07)

## Owns

- `packages/server/src/advertising/transport/accounts.ts` (four rows, one entry of `DISCOVERY_SHARED`, `checkManager`, and the
  reading of `advertiser_ids` and `filtering.account_ids`)
- `packages/server/src/advertising/transport/managed.ts` (`isManagerCall`), `packages/server/src/advertising/transport/reach.ts`
  (TikTok's line)
- `packages/server/test/advertising/transport/{accounts,requests,managed,discovery,reach}.test.ts`,
  `packages/server/test/advertising/transport/requests.ts` (samples)
- `packages/server/test/advertising/managed/door-table.test.ts` (the attack case of this step)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **Look at `main` first:** TADH may have taken the row of `/identity/get/` or its entry of `DISCOVERY_SHARED` in its last step.
  What stands there is not written twice; compare it with this brief, mend a difference and name it in the report.
- Three rows exactly as Q41.1212 gives them. The second look covers one id and refuses two, none, and an id under another name.
- **The fourth row** (contract section 6, point 22): `GET /open_api/v1.3/identity/get/`, `target: { role: 'account', always: true
  }`, `shared: true`, and its path in `DISCOVERY_SHARED`, else `checkDiscovery` refuses a connected tenant's own list, which has the
  same path. TADT's `accountOf` answers the advertising account there, not our Business Center. So for this row alone, marked in the
  row, `checkManager` and `isManagerCall` take an `accountOf` that equals the target's id; for every other row it stays our manager.
  The request must name our Business Center as `identity_authorized_bc_id` and `identity_type` `BC_AUTH_TT`, else it is refused: any
  other kind is not asked for with our access.
- **At the tenant's door** `reach.ts` refuses `/identity/get/` for every managed row, whatever `objects` and `owned` say: with our
  token the answer names the TikTok accounts of all tenants. At TADH's `783d0a829` it passes with `owned` true, and with
  `identity_type` `TT_USER` even without `objects`. `reach.ts` also refuses a managed request that names `identity_authorized_bc_id`
  or `bc_id` **in its query**, whatever the path: today the first passes at the ad create when `owned` vouches for it. The **body**
  of an ad goes on naming our Business Center, with `objects`. Connected rows and discovery are as before.
- One sample per row and its swapped form, in the form of the others there. The request of each sample is what TADT's real wire
  builds: made once with it, written down, and compared with the fixture of TADMS07, because the server does not import a wire.
- A line in `docs/DECISIONS.md`: the table grew by four rows, why, the one row whose `accountOf` is the target, and that it was
  reviewed as a contract.

## Done when

- each sample passes with its `target`, is refused without it and in each swapped form; the list of trades needs none; the closing
  is refused for `sendWire` and `sendDiscovery`
- the list of linked accounts: passes `sendManager` with T1's account as `target`; refused without `target`, with T2's account in
  the request or in `target`, without a Business Center, with another one, with `TT_USER` and `CUSTOMIZED_USER`; refused by
  `sendWire` for a managed row, for each kind, also with `owned` answering true; **both ways of a connected tenant still pass**:
  `sendWire` for a connected row, and `sendDiscovery`, which fails without the entry of `DISCOVERY_SHARED`. Every other row still
  refuses an `accountOf` that is not our manager
- the ad create of a managed row: our Business Center in the body with `objects` passes, in the query it is refused
- `attacks --step TADMS07b` passes
- every older test of `transport/` passes unchanged
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/transport
  packages/server/test/advertising/managed/door-table.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS07b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS07b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS07b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Everything else in `transport/`.

## Review

By an agent that did not see the work, on Opus at high effort. As a frozen contract: read the four rows against TikTok's pages, and
try two ids, an id as a number, a nested or repeated member. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- The chain session, from TADH: what the door gives stands in autobuild/archive/TADH/reports/TADHS17.md, section "For the chain session"; the table to copy for a call through the door is packages/server/test/advertising/transport/door.test.ts. TADH-F8: `feature_off` as the answer to a pause means "not stopped" (a token that ran out, a plan without advertising). A stop pauses campaigns, ad sets or ads, never a Google keyword or a Microsoft insertion order.
- TADMS07 (review): `packages/ads-wire-tiktok/src/account-of.ts`: add `/bc/industry/get/` to `NO_ACCOUNT` and correct the two comments that say "two paths"; `accountOf` then answers null for the list of trades and still throws when an account or a Business Center stands in it. Own by name `test/account-of.test.ts` (one case each way) and `test/transactions.test.ts`, where the test `the requests` expects `no account` for `listTrades` and must expect null.
- TADMS07 (review): at the door (read at `origin/claude/final-build-tadh-c`, 05f0172f7) `checkManager` already lets `accountOf` null pass, but `isManagerCall` in `transport/managed.ts` refuses it twice: `accountOf` must equal our manager, and the request must name our manager unless `mayNameNobody` says otherwise. Both need the exception for `GET /open_api/v1.3/bc/industry/get/` alone.
- TADMS07 (review): at the same commit `MEMBERS.tiktok` of `transport/accounts.ts` does not know `account_ids`; it has to count as an account, else the list of transfers names no target.
- TADMS07 (review): compare `targetOf` with the target too: it is null for our Business Center in an advertiser's place, while `checkManager` drops every id equal to our manager before it looks for the target.
