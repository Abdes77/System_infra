STATUS: DONE

# TADHS16c: what the bindings need from the door

Verify: exit 0

## Done when

- **`pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts packages/server/test/isolation/advertising-transport.test.ts`**: `Test Files 18 passed (18)`, `Tests 1227 passed (1227)`, exit 0.
- **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (2668 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each `verify: ok`, exit 0.
- **`pnpm verify`**, once and in full, with nothing else running: `verify: ok in 1699.8 s`, `exit 0` (`.tmp/verify-TADHS16c.log`). `tools/seed/platform.test.ts` ran once before it, as the brief says for a rebuilt `erp_test`.

## The contract

Sources are in `packages/server/src/advertising/transport/`, tests in `packages/server/test/advertising/transport/`.

| Point | What was built | Tests |
|---|---|---|
| 1. Results' pace key | `paceKeyOf(platform, accountId, url)` in `pacing.ts`, used where `index.ts` builds the call, and in `noteRate` with the optional `host` | `send-wire.test.ts` "a stop of Google's results holds back no pause, and one of the account no results" (real database, local server, `retry-after: 3600`); `pacing.test.ts` "the key of Google's results" (letter case, dot at the end, platform-wide stop, common window) |
| 2. LinkedIn's `DELETE` | The pair in `RESTLI_METHODS`; `LINKEDIN_DRAFT` in `reach.ts`: three kinds, one id, no query, no body; the account itself refused in `accounts.ts` | `request.test.ts` "takes exactly five pairs of that header and a method"; `reach.test.ts` "DELETE" (25 refused paths, 15 spellings of a creative's URN, own and foreign); `accounts.test.ts` "refuses to delete a LinkedIn account at every door" |
| 3. TikTok's `call_to_action_id` | An `object` in `accounts.ts`; `identity_authorized_bc_id` unchanged | `accounts.test.ts` "takes TikTok's button portfolio for an object, wherever it stands" and "keeps the center of a TikTok identity an identity, not a manager"; `reach.test.ts` "an ad with a button portfolio, only when it is vouched for". The existing "the TikTok accounts of our center" holds the refusal of `/identity/get/` with our center for a managed row |
| 4. Reserve for pauses | `takeSlot` asks the window with the rate less a fifth for a normal call, with the full rate for `safety`; no migration | `pacing.test.ts` "the reserve for pauses" on every platform, and "keeps the reserve in the window of 4100" on the real database function |

I broke the source in six ways, one at a time, and ran test files that cover it. Each time tests failed: no reserve, no `DELETE` rule in `reach.ts`, no rule for the LinkedIn account, no `call_to_action_id`, no key of its own, `index.ts` without `paceKeyOf`.

Samples added to `requests.ts`, none changed or removed: three LinkedIn `DELETE`s under the operation `setStatus` (`removed` of a draft) and one TikTok ad with `ad_configuration.call_to_action_id`.

## Existing assertions changed, because the reserve lowers the number

All in `pacing.test.ts`:
- "has the requests a second of our app ...": the `max` a normal call asks for is 7, 7, 4, 4, 16 instead of 8, 8, 5, 5, 20.
- "stops one tenant at its share and everybody at the rate less the reserve": the number of calls that fill the second; the title follows.
- "... so TikTok makes three ads a second": three creates of cost 2 fit into 7, four did not; the title follows.
- "refuses a cost that is no whole number from 1 to the rate": the highest cost a normal call may have.

The clean-up of the real-database block also removes the rows of a second tenant.

## Deviations:

- **`DELETE` of a LinkedIn ad account was not refused at every door before this step.** For a connected account, `/rest/adAccounts(<id>)?account=<own>` passed the account check; the test shows it with the new rule taken out. The same rule covers `/v2/adAccounts/<id>` and `/v2/adAccountsV2/<id>`, which I did not probe one by one without it. The brief says "stays refused", so `accounts.ts` now refuses it in every version. This is narrower than before; no wire sends one.
- **One more thing passes than the header pair:** a managed row's TikTok ad with a vouched `call_to_action_id`. It was refused with every value because the member was unknown. Contract point 3 asks for this; the brief's Outcome does not list it.
- `DELETE` for a managed row is narrower than before: until now every path of LinkedIn's list took it without the header, whole collections, forms and `?ids=` included.
- A creative is taken in the wire's one spelling only (`urn%3Ali%3AsponsoredCreative%3A<digits>`). I read "a creative's URN in every encoding: refused" as every other encoding, since `deleteDraft` itself names a creative by that URN.

## For the chain session:

- **Not built, by the chain session's word:** the host `adinsight.api.bingads.microsoft.com` (TADB2's ask after this track is in `main`), any split of ids at `~`, the second word of TikTok, `/identity/get/` through `sendManager`.
- **The reserve stands as a fifth on every platform.** Requests a second:

| Platform | Rate, also the limit for `safety` alone | Reserve | All normal calls together | One tenant |
|---|---|---|---|---|
| TikTok | 8 | 1 | 7 | 1 |
| Google | 8 | 1 | 7 | 1 |
| Microsoft | 5 | 1 | 4 | 1 |
| LinkedIn | 5 | 1 | 4 | 1 |
| Meta | 20 | 4 | 16 | 4 |

- **TikTok's ad creation (`cost: 2`) falls from 4 to 3 a second** for our whole app. Q41.422 of `autobuild/SPEC.md` still says 4.
- What pauses use counts for normal calls too: in a second with 4 pauses at LinkedIn no normal call goes.
- The reserve does not touch Meta's window of one object (one change in 30 seconds): a pause of an object changed in the same window still waits for it, as before.
- `noteRate` with `accountId: null` still stops the whole platform, pauses included, also with the Data Manager's `host`. A binding that means the results must name the account.
- TADT2 Q41.1579 point 3 says that `/creative/` passes `reach.ts` as it stands. It does not: no `creative/` path is in `TIKTOK_CALLS`, so `createCallToAction` (`POST /creative/portfolio/create/`) is refused for a managed row until TADT2S06 adds it, and its `asset_ids` is a member `accounts.ts` does not know.

## Skipped:

None.

Existing code (rule 14): nothing generic was built, so nothing was searched. No UI. No file under `packages/*/test/contract/` or `docs/contracts/` changed. `autobuild/state.json` was already modified when I started; I did not touch it.
