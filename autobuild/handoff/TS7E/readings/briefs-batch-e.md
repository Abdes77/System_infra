# Briefs of batch E (TS7ES07c, 08a, 08b, 08c, TS7ESVE): findings

Method: reading only (HEAD, origin/main, planfix, node_modules). Nothing was run: no test, database, server or pnpm. "Read" = seen in the file named; "inferred" = concluded from it. `P/` = packages/. Line numbers of code are of HEAD unless `main:` stands before them.

## MUST

**M1. 08b:22, 08b:36, 08c:34 - sign-out with the platform away stays `503` for real clients.**
Read: the library's rate limiter runs before the endpoint (better-auth dist/api/index.mjs:168-175, `onRequest`; better-call dist/router.mjs:103, outside its try/catch) and asks the platform (`auth_counter_hit`, P/server/src/auth/rate-limit.ts:64) whenever the request has a usable `x-forwarded-for`. Its failure is noted (auth/instance.ts:494) and thrown by auth/unavailable.ts:122-134 as `503`. So the sign-out endpoint never runs, there is no "library's answer" to let stand, and no cookie is cleared, although `region.session_end` has run.
The test would pass all the same: without `x-forwarded-for` nothing is counted (rate-limit.ts:53-57: "only local runs and the test suites send none; the host always sets it").
Change 08b:22: "The library's rate limiter asks the platform before the endpoint, so its call throws. When a copy is ended (now or before) and the library's call fails on, or hides, a connection failure, auth/router.ts itself answers `200 {"success":true}` and clears the session cookies with the library's own cookie names and attributes."
Change 08b:36 and 08c:34: "the request carries `x-forwarded-for`; with `stall` too, within 10 s".

**M2. 08b:23, 08b:37 - only the first of two cookies would be taken out.**
Read: better-call dist/cookies.mjs:35 keeps the **first** cookie of a name. Inferred: with `name=A; name=A` a builder who removes one leaves the ended A, and accept-invitation, two-factor and get-session accept it from the platform row that still stands until the push.
Change 08b:23: "takes **every** cookie of that name out of the request". Change 08b:37: add the row "the ended cookie sent twice".

**M3. 08a:22 (and 08b:21, 08b:22 "where copies are read") - the condition leaves out the stored `all`.**
Read: 08a:22 says "when `readsCopies()` holds and the request's host is a tenant that is not switched off". `readsCopies(env)` is the environment only (07a:21); **no key means `platform`** (07a:22). Taken literally, sessions are read from copies as soon as `REGION_READS=copies` is set, before `pnpm region:switch` saw every tenant copied: `401` for everybody not copied yet, and the client drops the session. 07c:20 states the rule rightly; 08a and 08b do not. No brief names a function that gives the decision.
Change 07a (Interfaces): export one function, e.g. `tenantReadsCopies(tenantId, env?)`: environment, then `all`, then the tenant's entry. Change 08a:22, 08b:21, 08b:22: "when `tenantReadsCopies(tenantId)`". Test in 08a:36: "`REGION_READS=copies` and no key `reads`: a platform session without a copy is `200`".

**M4. 08c:21 - "what runs out is `isDbUnavailable`" has no owner, and for a write it is unsafe.**
Read: `isDbUnavailable` is in P/db/src/connection-failure.ts, which is not in Owns (08c:12-14). It knows ECONNREFUSED, ECONNRESET, ETIMEDOUT, `CONNECT_TIMEOUT`, 57P01, 57P03 and FATAL 42501/28000. It does not know the driver's own codes for this case, `QUERY_TIMEOUT`, `QUEUE_TIMEOUT`, `CONNECTION_CLOSED`, `CONNECTION_DESTROYED` (postgres 4.2.0, README "Errors", src/connection.js:820, src/query.js:299), so a stall or a `cut` during a statement ends as `500`. Its head rule: a write that may be half done or committed is never "try again later". auth/unavailable.ts:63-81 sets `changed` only **after** a write succeeded, so a sent insert without an answer would be offered as "try again".
Change Owns: add packages/db/src/connection-failure.ts and packages/server/src/auth/unavailable.ts. Change 08c:21: "No connection, a wait in the pool's queue, or a **read** without an answer: `isDbUnavailable`. A **write** that was sent and got no answer is not: its outcome is unknown, and in the sign-in library it counts as `changed`." Test: a write stalled after it was sent is not a `503`.
Follows from it: 08c:34 "a table of the managing procedures gives `503`" holds because their first statement is a read (members: `findMember`); the brief should say so, and name any that starts with a write.

## SHOULD

**S1. 08c:21, 08c:34 - which clock, and many calls at once.**
Read: one pool of `max: 4` per platform URL for the whole process, shared by `platformApi` and `authDb` (P/db/src/platform-api.ts:152-165, 1493-1495). The driver has `query_timeout` (waiting and running together), `queue_timeout` (also for `begin`/`reserve`) and `cancel_timeout` (5 s more before a silent connection is closed); `connect_timeout` alone does not count the wait in the queue (README 707-721). With `query_timeout` 5 and the default `cancel_timeout` a silent statement can take 5 + 5 s, the whole 10 s of 08c:34 (inferred).
Change 08c:21: "the 5 s count from the call, the wait for a connection included; `cancel_timeout` is short enough to stay under the 10 s". Change 08c:34: add "40 managing calls at once with `stall`: all end within 10 s, and an ordinary request beside them is as fast as usual".

**S2. 08c:21 - "in copies mode" against a pool made once.**
Read: the pool is made at the first call and kept (platform-api.ts:155-164); the switch changes at run time and per tenant (07a:22). "The EU and a region on `platform` keep today's settings" cannot be met by options of the pool once the switch moves. Change: "decided by `readsCopies(env)` when the pool is made, not by the stored switch; a region with `REGION_READS=copies` whose switch says `platform` has the limits too".

**S3. 08b:12, 08b:20 - "the hook's end" is not reached by every sign-in, and its file is not named.**
Read: `after` in P/server/src/auth/signin-hooks.ts returns at :457 for a session without an entry (support sessions) and at :470 on ordinary success; `signin_sessions_end_weak` is at :1095. Change 08b:12: name auth/signin-hooks.ts. Change 08b:20: "also for a support session, which leaves the after hook early". (The list of 08b:34 would catch it, late.)

**S4. 08b:12, 08b:20 - a first single sign-on makes a member, and no owned file sees it.**
Read: P/server/src/routes/sso.ts:160-161 calls `ensureMembership` (sso/membership.ts:149-166, through `addOrganizationMember`), then `createSsoSession`. Neither file is in Owns, 08b:20 says "member added" without naming it, 08b:34 lists "each member change" without it. Inferred: with only the session pulled, the new person's first requests are refused as "not a member" until the delivery. Change 08b:20: "member added (also by a first single sign-on: `addOrganizationMember` in auth/index.ts is the one place), and before the session is pulled". Test in 08b:34: "a first single sign-on of a person who was no member".

**S5. 08b:23 - "The home database away: `503`" also hits tenants read from the platform.**
Read: 08b:23 asks `region.session_ended` "in a deployment with a home database", whatever the switch says, and `getSession` on the platform path does too. So for a tenant switched back to the platform an outage of the home database refuses every signed-in request, and each request costs one question more. It is the safe choice (else an ended session is accepted again), but the Outcome (08b:4) reads as if such people were never kept out. Change: say in 08b:23 "also for a tenant read from the platform: refusing is chosen over reviving an ended session", and the same in docs/DECISIONS.md; test: a tenant on `platform`, home database closed: `503`, never `401`.

**S6. 07c:24 - `GET /api/health/ready` is not mentioned.**
Read: P/server/src/health/facts.ts:78-95 runs `assertSafeDbRole`, then `pingDb('client')` (the platform); a failure is `unavailable`. So with the platform away a region that works answers `503 not_ready`. health/facts.ts is not in Owns. Change 07c:24: say what `/ready` answers then (recommended: as `/api/health`, home database for the platform, platform as a code only for the holder of `CRON_SECRET`), and own health/facts.ts; or say that `not_ready` is meant.

**S7. 07c:12, 07c:19 - the new field is lost before it reaches `sleepAllowed`.**
Read (main): packages/jobs/src/worker.ts:339 builds a new `{ id, kind, touchedAt }` for `sleepsNow`; `ServedDatabase` (lane.ts:203) and `ListedDatabase` (worker.ts:164) pick named fields; sleep.ts:161 and :303 take `Pick<QueueDatabase, …>`. Inferred: a note left from before the switch puts a lane to sleep at the worker's start. Only sleep.ts is in Owns. Change 07c:12: add packages/jobs/src/worker.ts and lane.ts (types and hand-on only). Test in 07c:35: "also with a sleep note left from before the switch".

**S8. 07c:35 - the test depends on an open point of batch D.**
Read: 07c:35 has "`jobs.sleep` on in its own store"; 07a:20 keeps that cursor in the region; briefs-batch-d.md S5 asks to read the switch from the platform. If S5 is taken, 07c:35 must say "`jobs.sleep` on where TS7ES07a reads it". Otherwise the test sets a switch that nothing reads and passes without proving anything.

**S9. 07c:19 - the dispatch URL alone is enough only with HEAD's `dispatchConfigured`.**
Read: HEAD accepts any `DISPATCH_TENANT_DATABASE_URL_<ID>` in a regional deployment (P/db/src/queue.ts:11-14, 684-687); main asks for the plain variable (main: `dispatchConfigured`), and then `queueDatabases` returns `[]` at once. merge-main-2-forecast.md:48-50 names `localDispatchIds` to keep, not this. Change 07c:19: add "(`dispatchConfigured` keeps its regional rule after the merge)". The test of 07c:35 should set only the `_<ID>` variables.

## Earlier findings: in the corrected text?
- briefs-sessions.md: 1 (02c:21), 2 (03a:42, 08b:23, 08b:37), 3 (08a:20, 08a:35), 4 (03a:43, 08a:35, 08a:37), 5 (03a, 03b), 6 (08b:12, 20, 34), 7 (08b:21, 34), 8 (08a:21, 35), 9 (08b:12, 22, 36; but see M1), 10 (09), 13 (08a:22, 35): in the text. 12: its 08c part is in 08c:34.
- ts7e-design-security.md 1 and 2: in the text (C3, 08a, 03a, 08b, 09). merge-main-2-forecast.md on 07c:19 and 07c:35: in the text.
- briefs-batch-d.md S5: not in 07a:20 yet (see S8).
- Not checked: the 03c part of finding 8; findings 11 and 12 against TS7ES11 line by line; ts7e-design-security.md after its finding 10.

## Looked at, nothing found (read, not run)
- 08a:20: the cookie reading (first cookie, last `.`, 44 characters ending `=`, the context's secret) is what the library does. 08a:22: the order session, host, network, pending, membership is today's.
- Pending second factor, method cut, total and idle limit, support hour, host binding: same functions on the copy's row; the parity table (08a:35) has a row for each. The one session rule found decided otherwise is M3; ended sessions that live on: M2.
- `verify-totp`, `two-factor/enable`, accept-invitation, password reset, roles, member removal, invitations: need the platform (the library's own reads, or `findMember`), so they do not pass on copies. `two-factor/disable`, backup codes and passkeys are closed on workspace addresses (auth/allow-list.ts).
- Step-ups (`assertFreshSignIn`: API keys, webhooks, network rules, sign-in policy) take the sign-in time from the copy and do pass with the platform away. The time is the platform's own value, so nobody becomes fresher; that a session ended in the EU is unknown in the region during an outage is accepted in TS7ES11's THREAT_MODEL list ("copies served without a limit of age").
- Foreign origins: P/server/src/app.ts:238 (`originStage`) refuses them for `/api/*` before the auth router, so ending the copy first (08b:22) opens no forced sign-out.
- Refusals that tell whether a tenant or user exists: none new found in the four briefs.
- 07c:21 (`regionsOffered`, two calls), 07c:23 (no circle), 07c:24 (30 s of the driver alone): agree with the code. EU: every new path is conditional on a regional deployment with a home database.
- Gates: the test folders and existing files named in the four entries of plan.json exist; the new files are each in an Owns list. TS7ESVE: sound, nothing found.
