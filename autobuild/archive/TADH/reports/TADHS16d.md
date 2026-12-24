STATUS: DONE

# TADHS16d: what an account under our manager may ask besides

Verify: exit 0

Three entries and the table are built. Nothing of the brief is left out.

## Done when

- **`pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts`**: `Test Files 19 passed (19)`, `Tests 1276 passed (1276)`, exit 0.
- **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (2673 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0.
- **`pnpm verify`**, in full: the second run ended with `verify: ok in 1809.4 s`, `exit 0` (`.tmp/verify-TADHS16d.log`): 1607 test files and 64059 tests passed, 26 files and 48 tests skipped (none by this step).
  - The first run ended with exit 1 on one test (`.tmp/verify-TADHS16d.first.log`): `packages/server-admin/test/plans/billing-policies.test.ts`, "edits default with the values it has". It compares the list of all plans before and after its own save, and a plan `before7711cea9b015` that it had not made was gone at the second look. I take that for a test file running beside it that removed its plan; I did not trace which one. This step cannot touch the file; it passes when run alone (9 of 9).

## The contract

Sources are in `packages/server/src/advertising/transport/`, tests in `packages/server/test/advertising/transport/` unless a path is given. `iso` is `packages/server/test/isolation/advertising-transport.test.ts` (real database, gate and sockets, tenants A and B).

| Entry | What was built | Attack tests |
|---|---|---|
| 1. TikTok, the ad | `identity_authorized_bc_id` is a manager's id and must equal the row's parent, at every door. For a managed row it may stand only in `creative_list[].creative_info` of the Smart+ create, beside a vouched `identity_id` | `reach.test.ts` "an ad under a TikTok account that is linked to our center"; `iso` "TikTok: an ad under A's linked account ..." |
| 1. TikTok, the list | Our Business Center is refused at every TikTok address about identities, at both doors of a tenant. The door reads our center from our manager's row | `accounts.test.ts` "our Business Center at TikTok's list of identities" (29 spellings); `managed.test.ts` "the TikTok accounts of a Business Center, at the doors of a tenant"; `iso` "TikTok: the list of our center's accounts at no door of a tenant" |
| 2. LinkedIn, a picture | GET of one image URN, plain or with `%3A`, without query or body, only when vouched for | `reach.test.ts` "the state of a picture"; `iso` "LinkedIn: the state of A's picture, not of B's" |
| 3. Microsoft, insertion orders | Search, `POST` and `PUT` with exactly the members of TADB2 Q41.1558; `PUT` needs `objects` at the tenant's door too | `reach.test.ts` "the insertion orders of an account"; `iso` "Microsoft: A's insertion orders, not B's" |
| 4. The table | `door.test.ts` | itself |

I broke the source in 12 ways, one at a time, and ran test files that cover it; each time at least one test failed.

Samples added to `requests.ts`, none changed or removed: four insertion order requests, two picture reads, a TikTok ad with two videos under one center, and the list of identities for a tenant's own center.

## Existing assertions changed

All follow from entry 1: the center of an identity is now held against the row instead of being vouched for.

- `accounts.test.ts`, "keeps the center of a TikTok identity an identity, not a manager": **replaced** by "holds the center of a TikTok identity against the row's parent, vouched for or not". Before, a request naming the row's own center without `objects` was `objects_missing`. Now it passes there, and another center is refused even when vouched for.
- `accounts.test.ts`, "are refused when an object is left out, or is not owned" and "a request that names its account passes, unless it names an identity": the row's own center no longer counts among the ids to vouch for. The second also expects `objects_missing` for Microsoft's `PUT` of an order.
- `reach.test.ts`, "the TikTok accounts of our center ...": the account check now refuses the list as well; the assertion that `reach.ts` alone refuses it stays.
- `managed.test.ts`, "takes of the samples what a connected account may send": a connected row that asks for our center's list is now expected to be refused; it was compared with nothing before.
- `support.ts`, `DISCOVERY_SAMPLES`: the list of **our** center no longer counts as a request that discovery sends. The new sample with a tenant's own center takes its place.

The pure tests pass `ourCenter: null` where they ask about the row alone. `requests.test.ts` lists five more operations.

## Deviations:

- **The addition of the track session is built: `DELETE` of a connected tenant's own LinkedIn ad account.** At the tenant's door a `DELETE` for LinkedIn now passes only in the form of a draft's address, the same expression `reach.ts` uses (`LINKEDIN_DRAFT`, now in `accounts.ts`). So `/rest/adAccounts/<own>/%20`, `/rest/adAccounts/<own>/-` and `/rest/%20adAccounts/<own>` are refused, and so is every other form. The three kinds of draft still pass, for connected and managed rows. Cases: `accounts.test.ts` "refuses to delete a LinkedIn account at every door" (10 paths added) and `iso` "no spelling with which a tenant ends its ad account by DELETE". A line is in `docs/DECISIONS.md`.
- **Our center is read from the row directly, not through `managerOf`.** `managerOf` answers null while our credential is refused, but the center is ours then too. The door reads the row in whatever state, and only for a request that names a center at such an address.
- **When no center can be read.** Without a row of our manager a tenant still lists the identities of its own center. A database read that fails throws, and nothing is sent; that case follows from the code and has no test of its own.
- **Narrower than the brief:** our center is refused at every TikTok address with `identity` in its path, not at `/identity/get/` alone; every `PUT` at `clientcenter.` needs `objects`; the collection `/rest/images` takes `POST` alone for a managed row (until now `GET ?ids=List(...)` passed there for vouched pictures).
- `checkAccount` has a new optional member `ourCenter`. Left out, a request that names any center at such an address is refused.

## For the chain session:

- **TikTok, the ad and the list (entry 1): `built`, both halves.**
- **LinkedIn, the state of a picture (entry 2): `built`.** `organizationsLookup` and `campaignConversions/...` stay refused for a managed row; the second is TADL2's own (Q41.1586).
- **Microsoft, the insertion orders (entry 3): `built`** from the member table of TADB2 Q41.1558. No vendor page can be read from here, so the member names rest on that table alone. A binding that sends any further member is refused for a managed row until `isOrder` in `reach.ts` names it. The host `adinsight.api.bingads.microsoft.com` is not built, as the brief says.
- **The table to copy (entry 4): `packages/server/test/advertising/transport/door.test.ts`.** One line per sample with four answers: connected and managed, first with everything vouched for, then without `objects`.

How the list of identities stands, when it names our Business Center:

| Door | Answer |
|---|---|
| `sendWire`, managed row | `wrong_account` with an alarm |
| `sendWire`, connected row, whatever its parent | `wrong_account` with an alarm |
| `sendDiscovery` | `TypeError`, "not for discovery (manager_call)"; no alarm, as for every refusal there |
| `sendManager` | `wrong_account` for now: the table has no row for it |

A connected tenant lists its own center through `sendWire` and `sendDiscovery` as before. A managed row may name no center at all there.

**For TADM, its planned row `GET /open_api/v1.3/identity/get/` in the manager's table** (all in `packages/server/src/advertising/transport/accounts.ts`):
- The row goes into `MANAGER_CALLS` (line 515) with `shared: true`. Without it `isManagerOnly` (line 669) refuses the path to every connected tenant.
- The same address must be added to `DISCOVERY_SHARED` (line 498). `checkDiscovery` (line 883, its test at line 903) refuses every GET at a path of the manager's table that is not listed there, `shared` or not.
- The refusal of our center does not depend on that row (`centersAsked`, line 703; the test at line 800). It runs for both doors of a tenant and not for `sendManager`, so it needs no change.
- The request names an advertiser beside our center, so the row needs a `target` of the role `account`. `identity_authorized_bc_id` now counts as naming our manager, which `sendManager` asks for (`managed.ts`, line 195).
- Tests that would show a break: `accounts.test.ts` "lets a tenant list the identities of its own center", `managed.test.ts` "a tenant lists its own center, with a row of our manager and without".

**Left open, found on the way:**
- `/rest/adAccounts/<own>/%20` with a `POST` that sets the account's status is not caught by the rule for `DELETE`: by the code, a connected tenant's request in that spelling passes the account check. It concerns the tenant's own account with its own sign-in; a managed row is refused by `reach.ts`. I did not test it or change it.
- The door knows only the center in our manager's row now. A center we had before staff replaced it is not refused by this rule.

## Skipped:

None.

Existing code (rule 14): nothing generic was built, so nothing was searched. No UI. No file under `packages/*/test/contract/` or `docs/contracts/` changed; the golden files are untouched. `autobuild/kpi.json` was written by the K1 run. `autobuild/state.json` was already modified when I started; I did not touch it.
