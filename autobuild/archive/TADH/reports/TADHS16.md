STATUS: DONE

# TADHS16: attack on the whole door

Verify: exit 0

(`.tmp/verify-TADHS16.log`: 1,528 files and 59,259 tests passed, 48 skipped.) It is the third full run. The first was ended
by a restart of the machine after 347 s, with no failure until then. The second failed on one test, my own `leak.test.ts`:
its search of the database had about 1,600 patterns and passed 120 s on a full database. It now searches for the few parts
all planted values share; the limit is as it was.

No tenant can reach any of the defects below today: nothing calls the door yet. The severity is what each would be once
TADS and TADM call it.

## Probed

"Red" means that the test failed on the code as it was before this step. Files: `iso` is
`packages/server/test/isolation/advertising-transport.test.ts`; the others are in `packages/server/test/advertising/transport/`.

| Attack | Result | Test | Severity |
| --- | --- | --- | --- |
| Under our manager: B's audience, pixel, video or form named beside A's own account, without `objects` | **Went out** (red at Google, TikTok, LinkedIn). Now refused at every platform | `iso` "B's ids in the row, the request and the objects", `reach` "must be vouched for" | medium |
| Under our manager: TikTok `/identity/get/` with our Business Center | **Went out** (red). It may list every TikTok account linked to our center. Refused | `iso` "does not fetch the TikTok accounts", `reach` | medium |
| Under our manager: LinkedIn `adTargetingEntities` for `audienceMatchingSegments` (TADL's wire sends it) | **Went out** (red). Would list the audiences our member sees. Refused | the same two | medium |
| Under our manager: a path or GAQL table nobody has looked at, at Google, TikTok and Microsoft's campaign service | **Went out** (red). All three are lists now | the same two | medium |
| Under our manager: an id under a member name nobody knows (`custom_audiences[].id`, `library_id`, `SharedListId`), or an unknown header | **Went out** (red). Refused | the same two, `accounts` | medium |
| A JSON body sent with the type of a form, or with no type | **Went out** (red): a platform would read other members than we did. Refused | `iso` "every odd spelling", `request` | medium |
| Meta and TikTok: an object given as JSON text inside the body | **Not read**. Read now | `iso`, `accounts` | medium |
| `x=1;advertiser_id=B`, `/123;x=B/`; Google's header `linked-customer-id` | **Went out** (red). Refused | `iso`, `accounts` | low |
| The caller changes its request while `owned`, a token or a slot is waited for | **The changed request went out** unchecked (red). The doors now work on a copy | `iso` "what was checked is what is sent" | medium |
| A platform is stopped while a request waits, or between a `401` and the repeat | **The request still left** (red). Asked again right before each one leaves | `iso` "a platform that staff stop" | medium |
| A row whose account id is `*` | **Accepted** (red): one `429` would stop the platform for everybody. Refused | `iso` "an account called *" | medium |
| Our manager's refresh token, replaced earlier, in a later answer | **Reached the caller** (red). Cleaned | `leak`, `managers` | low |
| A credential in an answer as Google's or Microsoft's JSON escapes it, or inside a longer base64 text | **Reached the caller** (red). Cleaned, and refused in a body | `leak`, `secrets` | low |
| `ads_hold_get` with old statistics | **Read all 50,000 stops of the platform**, now 1 row | `packages/db/test/ads-pace.test.ts` (red: 5,002 rows) | low |
| A tenant's own refresh token, replaced earlier, in a later answer | **Open, accepted as F-38** | none | low |
| B's row, B's connection, B's `accountOf`; discovery and signed-in accounts with B's connection | Held | `iso` | - |
| Double percent, full-width digits, `%2F`, dot segments, capitals, repeated members and query names, byte order mark, UTF-16, form body, two objects, method override | Held | `iso` "every odd spelling" (both origins, five platforms) | - |
| Moving money or closing an account of B, at both doors | Held | `iso` | - |
| Two processes: A and B during one refresh; a `429`, a used-up share and an alarm of A | Held: B was never held or alarmed | `iso` "two processes" | - |
| Credentials in answers, errors with cause, console, stdout and stderr, the reporter's payload, the stand-in's files, every table of every schema: over each gate code, 401, 429, a refused refresh, a failed store, a wrong inbox, the staff procedures and whole sign-ins | Held but for the three rows above | `leak` (75 cases; a value was found in each kind of sink, so each is live) | - |

## The points the earlier reviews left open

- **`reach.ts`.** Google, TikTok and Microsoft's campaign service are lists: method and path, Google's operations of
  `googleAds:mutate`, and the tables a GAQL text may read. I checked them against the wires on the branches of TADG, TADT, TADB
  and TADL: 467 of the 513 requests their fixtures build pass. The other 46 are discovery, calls of our manager, Microsoft's
  `findTargets` and the two lists refused above. The fixtures were copied in for that run only and are gone again.
  `reach.test.ts` reads the fixtures of every wire that is there, so each is proven again when it is merged; today that is Meta's.
- **TikTok identity, objects without `objects`, the replaced refresh token.** Closed, see the table. I could reach no vendor page,
  so what TikTok's list really holds is not confirmed; it is refused because nobody could say.
- **4100.** `ads_hold_get` had the fault and is corrected in place. `ads_hold_clear` used its whole key in every state I measured and
  is unchanged. The clean-up with a long transaction open: about 0.08 ms for each 1,000 deleted windows (31 ms at 400,000, 0.6 ms
  without). At full rate for a whole day that is about 0.3 s a take, calculated, not measured; it then answers `paced`, never too much.
- **A closed or unpaid workspace.** The door does not stop there, and must not: a pause has to work at every billing stage, and a balance
  is moved back after a closing. `send-wire.test.ts` holds it.

## Done when

1. The eight paths of the brief: `Test Files 49 passed (49)`, `Tests 1790 passed (1790)`, `leak.test.ts` among them.
2. `pnpm test packages/server/test/isolation/advertising-transport.test.ts`: `Tests 67 passed (67)`. `pnpm kpi:k1 --gate`: exit 0, 0 leaks in
   2,645 cases. `pnpm kpi:k2 --gate`: exit 0, 13,003 of 13,003.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The full verify: above.

## For TADS

- **Pass `objects` for every request of a managed row.** Q41.1108 gives it only when `accountOf` is null and at Microsoft. Without it nothing
  leaves for a managed account, with an alarm, also under the fake.
- **`advertising.stop` can fail under a billing policy with `readonly_features`:** it takes `advertising.<platform>`, `advertising.managed`,
  `connectors.core` and `connectors.oauth` from a restricted tenant, and the door then answers `feature_off`. Those keys must stay. I read
  this in `middleware/allowance.ts`; no test shows it.
- The check given to `registerPlatformStop` is asked at least twice per request, so it should be cheap.
- For a managed account call TikTok's `listIdentities` without `managerId`, and offer no search for audiences at LinkedIn.
- A new path, table, header or id for managed accounts must be added to `reach.ts` or `accounts.ts`.
- `sendManager` answers can still name every tenant's account; TADM must pick out the tenant's own.

## Deviations

- Existing tests I changed: `reach` and `managed` expect a refusal for the list of our Business Center; `send-wire` expects the second question
  of the stop; two cases of `request` got a content type or lost a body no wire sends. In `support.ts` the marked values share a part.
- `docs/security/findings.json`, its lock and the generated lines of `docs/BUILD_REPORT.md` are outside "Owns": F-38 is written as
  docs/HOWTO.md asks. Closing it needs `connectors/registry.ts`, which this step may not change.
- The new case in `ads-pace.test.ts` empties `platform.ads_holds` inside a transaction it rolls back: only then are the statistics old.
- `connectors/oauth/refresh.ts` and `callback.ts` pass on an error of the gate that has no code as it is. The gate throws only fixed texts there,
  so nothing leaks; I left them alone.
- The local databases were rebuilt as TADHS06 says. No frozen contract file and no golden file changed. `autobuild/kpi.json` was written by the KPI runs.
- Reuse (rule 14): no search; all of it is specific to this contract. No screen was left out.

Skipped: none. The step has no live check.
