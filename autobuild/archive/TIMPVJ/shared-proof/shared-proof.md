# Three shared OAuth suspicions: proved or refuted

Tree: main checkout HEAD a4945993e (shared clone, deleted afterwards). Test: one throwaway file, real egress gate, real local HTTP servers as the vendor, the shared test database, `testApp()` for the API answers. The refresh job was run as its handler (`refreshOAuthConnections`) for the test's own tenant, not through the queue. 15 cases, all ran.
Kept beside this file: test `shared-proof.test.ts.txt`, repair `shared-proof-repair.diff`, output `proof-out.txt` (today) and `proof-out-repaired.txt`.
Not done: no real vendor was asked. Statements about real vendors marked [memory] are not checked.

| Point | Verdict | Severity |
| --- | --- | --- |
| P1 | **Proved. The behaviour was written in the step brief, so the code does what was planned; the consequence is not recorded as accepted anywhere** | **High** for `invalid_client` (rare, but hits every tenant); medium for 403/404/200 HTML |
| P5 | **Proved**, all three places, and `audit.list` too | Low to medium (only a vendor that behaves very oddly) |
| P6 | **Proved**, and worse at one point: `callConnector` throws, and sign-in is impossible | Low (no known vendor sends over 100 scopes) |

Paths below: `O` = packages/server/src/connectors/oauth.

## P1. An odd answer to a refresh ends the sign-in

**Lines.** `O/refresh.ts:225` passes only 429 and 5xx as transient; `:229-230` marks every other answer without tokens (`refused(answer.code)`); `:108-112` `failedNow` is true for ever for a code-flow connection; `:175` and `:194` then answer without asking the vendor. `O/flow.ts:394-405`: no JSON, or a status outside 2xx without `error`, is `oauth_bad_answer`; an `error` is `oauth_<error>`. The job leaves marked code-flow rows out: `packages/server/src/jobs/connections-oauth-refresh.ts:78-80`.

**Test core.** Token ends in 40 minutes; the token address gives one odd answer to the job; then the vendor is healthy. Job again, a call with the token run out, and last only the mark is taken away and the call is made once more.

| Answer, once | Code kept | 2nd job asks vendor | Call after the token ran out | Refresh token still alive | Call with only the mark removed |
| --- | --- | --- | --- | --- | --- |
| 403 HTML, 200 HTML, 404, 408 | `oauth_bad_answer` | 0 times | `oauth_refresh_failed`, not transient, 0 requests | yes | ok |
| 400 `temporarily_unavailable` | `oauth_temporarily_unavailable` | 0 times | same | yes | ok |
| 503 HTML (control) | none | 1 time | ok | yes | ok |

The last column is the proof that a later try would have succeeded.
In the 200 HTML case the fake did not rotate. If a real vendor rotated before the page was put in front, the sign-in is lost whatever we do.

**Wrong client secret for one job run** (the fake itself answers 401 `invalid_client`): three code-flow connections and one client-credentials connection were all marked in that run. Secret repaired: 0 requests, all three code-flow calls `oauth_refresh_failed`, also after 16 minutes. The client-credentials one healed by itself after 15 minutes.
Speed, from the constants: one-hour tokens are always "within the hour", the job runs every 30 minutes, 20 connections a run (then `again`). So by reading, one bad or expired secret marks all one-hour connections of that vendor in all tenants in about half an hour.

**What a person sees.** The access token in hand works until it ends (tested: ok). Then calls fail with `oauth_refresh_failed`; an import source says `signed_out`, advertising `sign_in_again`. Each administrator gets one notification, email on by default: "The outside service refused to renew the connection's access. An administrator must connect it again in the connection settings." It is the wrong advice for these causes. `connections.oauth.status` still says `connected: true` beside `refreshFailedCode`. The linked page `/settings/connections` has no OAuth button or state (`apps/client/src/views/settings/connections.tsx`, nothing of `oauth` in it): the way out is the procedure `connections.oauth.start`.

**By design?**
- Yes for the mechanism: `autobuild/archive/TOAU/steps/TOAUS06.md`, point 9: "A refusal by the vendor (a `readTokenAnswer` code, a `4xx` other than `429`): `markRefreshFailed`". Its purpose there: "a refused grant is not hammered".
- `docs/DECISIONS.md:3294`, `docs/ARCHITECTURE.md:7044` and `docs/RUNBOOK.md:1753` speak of a refused *grant*. None says that a page of HTML or our own wrong secret counts as one. The RUNBOOK (step 3) knows the "every tenant" case, but not that everyone must then sign in again.
- `docs/DECISIONS.md:6582` and `:6590` (TADHS09) decided the **opposite** for our own manager credentials: only `invalid_grant` (LinkedIn also `invalid_request`, Microsoft also `interaction_required` and `consent_required`) is definite, since the others "come from our own app's settings, which no new sign-in heals". Code: `packages/server/src/advertising/transport/managers.ts:483-488, 523`.
- Tests pin only `invalid_grant` for the code flow (`oauth-refresh.test.ts:344`), `unauthorized_client` for client credentials (`:376`), 503 and timeout (`:422`). None pins HTML, 404 or `invalid_client` for the code flow.

**How likely.** `invalid_client`: real. A mistyped variable at a deployment, a rotated secret, or a client secret that ran out (Microsoft app secrets have an end date [memory]; `microsoft_calendar` and `microsoft_ads` use one). Rare, but every tenant at once, and only each customer can repair it. 403 or 200 HTML: a bot challenge or a maintenance page; Jobber's *documentation* host gave a 403 challenge (`autobuild/JOBBER_FACTS.md:7`), its token host was never tried. 404 or 408: seldom. Damage today is bounded: `connectors.oauth` is off unless granted.

**Smallest repair** (`O/refresh.ts:230`; the list as in `managers.ts`, best moved to one shared place):

```ts
if (!answer.ok) {
  if (flow === 'code' && !grantIsDead(def.key, answer.code)) return BUSY; // transient, lease given back
  return refused(answer.code);
}
```

`grantIsDead`: `oauth_invalid_grant`; `linkedin_ads` also `oauth_invalid_request`; `microsoft_ads` and `microsoft_calendar` also `oauth_interaction_required` and `oauth_consent_required`. Client credentials keep their 15 minutes. Do not answer `http_403` or `http_404`: `intake/sources/run.ts:215-216` reads them as `not_allowed` and `not_found`.
Tried: every odd case then refreshes by itself; `invalid_grant` still marks.
What it costs: nobody is told of an `invalid_client` that stays (as with a 503 today), and a call with a run-out token asks the vendor each time. So log the code for staff, and better keep a short pause. Dead-token codes of other vendors must be added to the list or they are asked for ever.

## P5. A token in `scope` is kept and shown in plain text

**Lines.** `O/flow.ts:416-419` takes any printable words up to 4,096 characters; `O/store.ts:110-116` checks only the count, empty words and control characters; `:257` writes the table, `:266` the audit row; `packages/server/src/procedures/connections.ts:182` answers them.

**Test core.** Answer `{ access_token: AT, refresh_token: RT, scope: "RT AT read" }`, once through the real start, callback and finish, once on a refresh; then a search for AT and RT.

| Place | sign-in | refresh | control (`scope: "read"`) |
| --- | --- | --- | --- |
| `tenant.integration_oauth` | both | both | none |
| audit row `detail` | both | both | none |
| `connections.oauth.status` | both | both | none |
| `audit.list` (HTTP 200) | both | both | (reads the whole tenant, so no control) |
| `tenant.outbox` | none | none | none |

**By design?** No. It breaks `docs/THREAT_MODEL.md:191`: tokens "never in `integration_oauth`, an audit detail, an event, an error or a log; `oauth.status` names no token".

**Severity: low to medium.** No vendor is known to do it, and an attacker would have to be the vendor, who has the token already. If it happens, a live refresh token stands in an audit log and members with `config.edit.workflows` or `manageMembers` of that same tenant can read it. No other tenant sees it.

**Smallest repair** (`readTokenAnswer`, after `O/flow.ts:419`): drop the word, never refuse the answer (a refusal would lose a rotated token, see P6).

```ts
const held = [answer.access_token, refresh].filter((t) => typeof t === 'string');
scopes = scopes.filter((s) => !held.some((t) => s === t || (t.length >= 16 && s.includes(t))));
```

Tried: none in all places. Not covered: the *old* refresh token repeated in `scope` (it is not in the answer; the caller would have to hand it in).

## P6. More than 100 scopes lose the rotated refresh token

**Lines.** `O/flow.ts:416-419` allows over 1,000 words; `O/store.ts:49, 112, 116` throws a `TypeError` above 100, before anything is written; `O/refresh.ts:258-262` gives the lease back and throws on. The table has the same limit (`3740_integration_oauth.sql:25`).

**Test core.** `fake.mode.scope` with 100 (control) and 101 words on a refresh, then a normal vendor.

| | 100 | 101 |
| --- | --- | --- |
| The call | ok | **throws** `TypeError: storeTokens: the scopes are not a list of scope tokens` out of `callConnector` |
| Stored refresh token | the new one, alive | the old one, **dead at the vendor** |
| Next call, normal answer | | `oauth_refresh_failed`, marked `oauth_invalid_grant`, administrators told |

- In the job: the run fails (`a refresh failed (TypeError)`) and the next run marks the connections `oauth_invalid_grant`. The other connections of the run are still tried.
- At sign-in with 101 scopes: `/settings/connections?oauth=failed&code=oauth_error`, each time, so such a vendor could never be connected.
- A vendor that does not rotate loses nothing, but every refresh throws.
- **Same end, found on the way:** a 200 answer with good tokens but `expires_in: 0`, `scope` as a JSON list, or `scope` over 4,096 characters is `oauth_bad_answer`: the new refresh token is thrown away. A list for `scope` is likelier than 101 scopes. Tests pin these refusals (`oauth-flow.test.ts:794-795`, `oauth-golden.json:1387, 1400`).

**By design?** No. `docs/THREAT_MODEL.md:192` promises that a rotated token "is always stored".

**Severity: low.** Our connectors ask for 0 to 7 scopes; an answer with over 100 is not known from any of them. For one connection the loss is final (a new sign-in).

**Smallest repair:** scopes are only shown, so cut and do not throw: `scopes = [...new Set(scopes)].slice(0, MAX_SCOPES)` in `readTokenAnswer`, with `MAX_SCOPES` exported from `flow.ts` and used by `store.ts`. Tried: 101 scopes on a refresh, in the job and at sign-in all work.
For the siblings (not tried): when `access_token` is good, treat an unreadable `scope` as absent and an unreadable `expires_in` as the default lifetime. That changes pinned tests.

## Order and limits

- P1 first; P5 and P6 are five lines in one function and go together.
- The repair ran only against the throwaway file; `tsc` of packages/server is clean with it. The existing suites were not run (one own file at a time was the rule).
- It touches sign-in, so it needs the independent review of CLAUDE.md.
- Vitest's global setup migrates, rebuilds and drops databases, so the test ran with its own configuration without it. The tenant of each of the two runs stays in `erp_test` until a normal run prunes it, as with every suite.
