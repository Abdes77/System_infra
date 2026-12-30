# KEEPERSTRIPE: independent security review of c826f21bbe (TADY-F8)

Reviewer did not see the work. Scope: `customRules['/stripe/webhook'] = false`, the 400 answered instead of thrown, `sayUnsigned`, the test and the documents.

## Verdict

Approve. No finding blocks the merge. Three follow-ups (one SHOULD, two LOW) and a recommendation for the two other provider webhooks.

## What was run

- `packages/server/test/billing/webhook-limits.test.ts`: 14 of 14 pass.
- Neighbours (webhooks, region-webhook, events-again, signin-library-facts, signin-before-limits, rate-request, sign-in, signin-routes): 9 files, 235 tests pass.
- Planted faults (each restored afterwards):
  - rule removed: 3 tests fail (signed burst, unsigned flood, mixed).
  - `'/**': false` in its place: 2 fail (`/sign-out`, `/get-session`).
  - `'/*': false` and `'/s*': false`: 4 fail each (the wildcard does not cross a slash, so the webhook is limited again and `/sign-out` is freed).
  - `'/stripe/*': false`: all pass. Not caught, and harmless today (see 1).
- A temporary probe (deleted) through the whole app: 26 path and method variants, the 400 answer on this commit and on its parent, forged bodies of 2 MB, a workspace address and unknown hostnames.

## 1. Does `false` free exactly this path? Yes

- better-auth 1.7.29, `dist/api/rate-limiter/index.mjs`, `resolveRateLimitConfig`: a key without `*` is compared with `===` to `normalizePathname(req.url, basePath)`; `false` returns before `customStorage` is called. The patch file of the library does not touch the limiter.
- The key order holds: no earlier key fits `/stripe/webhook` (the only wildcard is `/two-factor/*`).
- Probe, three requests each from a fresh address: only `POST /api/auth/stripe/webhook`, the same with a query string, and a dot-segment form the URL parser folds to that same path reach the handler (400). Trailing slash, double slash anywhere, upper case, `%77ebhook`, `%2F`, `;x`, `/webhookx`, `/stripe/other`, a doubled base path, the path without the base path, and GET, PUT, HEAD, OPTIONS all answer 404 from the allow-list before the library, with no counter and no statement.
- `normalizePathname` strips trailing slashes, so `/stripe/webhook/` is also free in the limiter, but it never reaches the library. No path the limiter reads as `/stripe/webhook` can be routed to a sign-in route: the comparison is on the same pathname the router uses.
- The ten rules of the other routes keep their numbers and windows (the test's table, checked against the counter rows).

## 2. What an unsigned flood costs now

- Platform address: 0 statements (probe and test), no counter row, at most one log line a minute per process.
- No `stripe-signature` header: 400 before the body is read.
- With a header: the body is read (2 MB cap of `bodyLimitStage`, `packages/server/src/app.ts:242`) and one HMAC-SHA256 is computed. Measured in the test process: 100 forged bodies of 2 MB took 2.9 s of CPU (about 29 ms each, of which about 14 ms is receiving the body, the same as a request without the header); 100 small forged bodies took 0.27 s. Resident memory rose by about 140 MB with ten such requests at once.
- Workspace address: one statement per request (usage), unknown hostname: one statement per request (host lookup). Both stood before the library's limiter before this commit as well, so neither is new; the commit removes the counter statement that came on top.
- Before the commit the 101st request of an address cost one statement and no body read; now it costs no statement and up to 2 MB of body plus an HMAC. The work per request is bounded, the number of requests per address is not.
- Judgement: acceptable. It is the same exposure `/api/email/events` already has.
- SHOULD (follow-up, not a blocker): a count of failures only, in memory, per address and hostname, asked with `peek` before the body is read and raised with `hit` only when the answer is 400. The repository has this shape already (`failedAuthLimiter`, `packages/server/src/middleware/route-limiter.ts:237`, used by SCIM). A signed event is never counted, so Stripe's bursts are untouched. The reason given against it in `docs/DECISIONS.md` (a wrong `TRUSTED_PROXY_HOPS` lets a stranger shut Stripe out) was equally true of the limit this commit removes, and the runbook already treats that setting as a fault to repair. A second cheap step: a smaller body cap for this path (Stripe events are far below 2 MB).

## 3. Returned instead of thrown

- Status, body and headers are identical on this commit and on its parent: 400, `{"message":"missing signature"}` or `{"message":"invalid signature"}`, `content-type: application/json` and the same four app headers.
- The only difference is the log: the parent wrote one `[Better Auth]: <message>` line per refusal, this commit writes `billing: webhook_refused` at most once a minute. Nothing in `packages/server/src`, `tools` or the runbook reads the old line.
- `dispatch.mjs`: a value returned by a `before` hook and an error thrown by it both end the request before the endpoint and before the `after` hooks, so no hook that ran before runs no longer, and none relied on the throw.
- A signed event cannot be swallowed by this change: 400 comes only from `packages/server/src/billing/webhook.ts:55` and `:61`, both before `onBillingEvent`; 409 and 500 are still thrown. The `catch` at `:60` turns every failure of `constructEventAsync` into 400, as before the commit.

## 4. Missing webhook secret

- `webhook.ts:53` throws 500 before the header and the body are looked at; no statement. The library logs it for each request (`dist/api/index.mjs`, `onError`: `INTERNAL_SERVER_ERROR`), now without a bound per address.
- Harm: log volume on a deployment that is already misconfigured; Stripe retries a 500, so no event is lost. LOW. The comment at `webhook.ts:8-11` ("nothing ... logged per request before the signature is verified") is not true for this branch. Smallest repair: say it through the same once-a-minute line and answer the 500 directly.

## 5. `/api/hooks/payments` and `/api/inbox/hooks/meta`

- Both prove the signature before any database read (`packages/server/src/routes/payments-hook.ts:27-45`, `packages/server/src/routes/inbox-hooks.ts:505-514`), and one sender posts for every tenant. At 5,000 tenants a minute above 600 from one sender address on one instance is plausible, and a 429 delays signed events exactly as in TADY-F8. The same repair is right.
- Smallest safe form: take the two exact paths out of the count-all rows of `OPEN_ROUTE_LIMITS` (`route-limiter.ts:185-187`) and put the failure-only limiter in front of each: `peek` before the body is read, `hit` only on the refused-signature answer (400 for payments, the refusal of `refuseAfterFloor` for Meta), keyed by address (and hostname for payments, as today). Keep the body caps (1 MiB, `INBOX_HOOK_MAX_BYTES`). The other routes under the two prefixes keep their rows. Meta's GET handshake keeps the count-all limit.
- Note for payments: the row is keyed by address and hostname (`keyByHost`), not by address alone as `docs/DECISIONS.md` says for it; the effect is the same for a single endpoint address.
- This touches open routes, not sign-in, but it should have its own test of the kind written here (a signed burst above the old number, an unsigned flood refused after N without a statement).

## Tests and documents

- The test is honest: it goes through the whole app, counts statements at the socket, reads the counter rows, and fails when the rule is removed or widened to a route that exists.
- LOW: `'/stripe/*': false` passes. Nothing else under `/stripe/` is on the allow-list today, so no route loses a limit; a line asserting that a second `/stripe/...` path is 404 or counted would pin it.
- `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and the DECISIONS entry match the code and the installed library, apart from the two notes above (the per-request log of the missing secret; `keyByHost` on `/api/hooks/*`).
