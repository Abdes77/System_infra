# Briefs TS7ES08a, 08b, 08c, 09, 11 (with 02c, 03a, 03b, 03c, 05) read against the sign-in code

Nothing was run and nothing changed. Each point was checked in the brief's text and in the code or library file named. Lines are lines of the brief file. Two MUST, eleven SHOULD.

Why store points are urgent: migrations are protected from TS7ES03c on (`autobuild/steps/ORCHESTRATOR_NOTES.md` line 20), so a function that 08a or 08b needs must be in 03a or 03b now.

## MUST

**1. TS7ES02c:22-23 (tests 02c:40, 09:34, 11:22): a report can extend or delete a session of any tenant.**
- Wrong sequence: line 20 only says the item's `tenantId` must be served by `p_region`. Lines 22 and 23 find the row by `sessionId`. A holder of region `na`'s key sends `ended: [{tenantId: <own na tenant>, sessionId: <session of an EU tenant or of the platform address>}]`: the tenant passes, the row is deleted. The same with `touches` extends it up to its limits. `auth.session` has its own `tenant_id` (0501), which nothing compares.
- Every listed test names the foreign tenant in `tenantId` ("another region's tenant is skipped"), so all pass without this guard. Needs a session id (a uuid; a person sees their own in `signin.devices`).
- Smallest change: in 02c lines 22 and 23 add "the row is found by `id` and `tenant_id = tenantId`; a session without a tenant is never touched".
- Test: report-functions.test.ts and case 13 of TS7ES11: own tenant id with the session id of an EU tenant, of a `ca`/other region's tenant and of a platform-address session, in `touches` and in `ended`: every row unchanged; the case fails when the `tenant_id` comparison is taken out.

**2. TS7ES08b:22 (with 03a:42, 08a:22): a session signed out in the region still works on the library's routes until the push, and can make a new session.**
- Wrong sequence: platform away, person signs out. Line 22: copy ended, cookie cleared, platform row stays until the push. Platform back, push not yet through (a minute; longer when `CONTROL_PLANE_URL` or the key fails, which nobody sees). Whoever holds the old cookie calls `/api/auth/*`: these routes read the session from the platform, not the copy (`gateSession` and `guardSecondFactor` in `auth/signin-hooks.ts` 755-800, 916-948; `heldSession` in `middleware/network.ts` 70). `POST /organization/accept-invitation` works. With a sign-in under 15 minutes old, `/two-factor/enable` then `/two-factor/verify-totp` replace the session (`REPLACE_ROUTES`, hook lines 411-427) and line 20 copies the new one into the region at once: signed in again, with the attacker's authenticator. The EU path has no such state: there sign-out with the platform away is `503` (`auth/unavailable.ts` 115).
- The same after `pnpm region:switch` puts the tenant back on platform reads before the push: the request path itself accepts it again.
- Smallest change: 03a gets `session_ended(p_tenant_id, p_token_hash) boolean` (ended rows are kept at least a day and while the push owes them). 08b: in a deployment with a home database the auth router drops the session cookie before the library when that answers true (sign-out excepted), and `getSession`'s platform branch treats such a session as absent. Name `auth/router.ts` in Owns.
- Test (copies.test.ts): fresh sign-in, platform port closed, sign-out, port open, no push pass: old cookie on `accept-invitation` (open invitation), `two-factor/enable`, `get-session`: `401` or null, no new row in `auth.session`, no member; the same with the tenant switched to platform reads; after the push still so.

## SHOULD

**3. TS7ES08a:9, 20 (tests 35, 36): the named cookie helper does not exist, and the one that does checks differently.**
- `better-call` exports `parseCookies`, `getCookieKey`, `serializeCookie`, `serializeSignedCookie` only; the verifying `getSignedCookie` is a method of an endpoint context (`better-call/dist/context.mjs` 39-51). `better-call` is no dependency of `packages/server`.
- The helper a builder will find, `getSessionCookie` of `better-auth/cookies` (index.mjs 264-273), takes `__Secure-erp.session_token` or `erp.session_token` or `erp-session_token` whatever the deployment, and its parser keeps the last of two cookies of one name (cookie-utils.mjs 155-166). The library's own check uses exactly `authCookies.sessionToken.name` and keeps the first (`better-call/dist/cookies.mjs` 35). So in production an unprefixed cookie, and the second of two, would be accepted in the region and refused in the EU.
- The library's secret is `context.secret`, which is not `authSecret()` when `BETTER_AUTH_SECRETS` is set (create-context.mjs 70-81).
- Smallest change: line 20: name and secret from `(await instanceOf(auth).$context)` as `auth/handoff.ts` 93-94 does (no statement); first cookie of that exact name; value split at the last `.`, signature 44 characters ending `=`, compared with `makeSignature` and `constantTimeEqual` of `better-auth/crypto`.
- Test: parity rows, in both cookie settings: the name without `__Secure-` in production and with it in development, `erp-session_token`, two cookies of the name (good then bad, bad then good), a signature of 43 characters, a value without `.`.

**4. TS7ES03a:43 against 08a:21, 37: `session_touch` is not `signin_session_touch`.**
- 0501 (lines 508-555) moves a row only when, under its lock, less than 90 % of the idle limit is left, and first sets a null `absolute_expires_at` to `greatest(created + 90 days, now + 30 days)`. 03a:43 moves for any later time and never sets the limit; 02c:22 neither.
- Wrong sequences: 20 requests at once each send a time some milliseconds later, so 20 moves (08a:37 wants one; counting rows of `touches` hides it, the key allows one row). A row with null columns (a server call that gives no methods, `auth/signin-hooks.ts` 390-404; rows from before part 5) has `touchDue` true on every request for ever, gets no total limit in the region or on the platform, and lives as long as it is used; the EU ends it. No caller makes such a row for a regional tenant today, so this half is a gap waiting, not an open door.
- Smallest change: 03a:43: "under the row's lock, only when less than 90 % of `idle_seconds` is left; a null total limit is set first by the rule of 0501; returns the new expiry or null". 02c:22: the same setting of a null limit.
- Test: store.test.ts: second touch right after the first returns null and leaves `expires_at`; a copy with null limits gets its limit at the first touch and is refused after it; 08a parity row "row with null columns, 91 days old".

**5. TS7ES03a:32-33, 36 with 03b:22 and 09:19: a set read before a report and applied after `push_done` shortens or ends a session somebody is working in.**
- Sequence A: idle limit 15 minutes, person returns at minute 14, the request touches the copy. The sender reads a `sessions` set (version V, old expiry). The push's report commits after V and `push_done` removes the touch. The set arrives: higher version, no unpushed touch, so rule 1 writes the old expiry back. The person reads for two minutes: `401`, and the client goes to the sign-in page (`apps/client/src/views/root.tsx` 80-83).
- Sequence B: region cut off longer than expiry plus 2 hours (02b:26), same crossing: the set lacks the session, rule 2 ends it, rule 3 keeps it ended. Both crons fire on the minute, so the crossing is likely right after an outage.
- Smallest change: 03b:22 `push_done` keeps a pushed touch, marked, for 10 minutes (an envelope older than the 5-minute skew is refused, so no older set can arrive later); 03a rules 2 and 5 read "not yet pushed, or pushed under 10 minutes ago"; `housekeeping` removes it after.
- Test (store.test.ts): touch, `push_take`, `push_done`, then a complete set with the old expiry, and one without the session: `session_check` still answers with the later expiry; 11 minutes later the same set ends it.

**6. TS7ES08b:20: the list of "at once" misses places that end or change sessions in the region.**
- Found by `git grep`: a policy change shortens `idle_seconds`, `absolute_expires_at` and `expires_at` by update (`signin_sessions_apply_policy`, 0501), so `revocations` alone leaves the old limits in the copy and 08a:36 ("no touch passes it") fails without a delivery; the outbox handlers of `signin.policy_changed`, `sso.connection.disabled`, `sso.domain.verify`, `sso.connection.activated` (`packages/server/src/cron.ts` 47-64, not in Owns); `signin_sessions_end_weak` after enrolment (`auth/signin-hooks.ts` 1095); the library's `revokeSessionsOnPasswordReset` (`auth/instance.ts` 548); `scim/provision.ts` 184; `custom-domains.ts` 209.
- Smallest change: line 20: policy and single sign-on changes pull `sessions` and `revocations`; add `cron.ts` to Owns; say for the others whether "within a minute" is accepted, and write those into the TS7ES11:40 list.
- Test: copies.test.ts with no delivery: after `policySet` with a shorter idle limit the copy's `idle_seconds` and `expires_at` are the new ones; after a password reset and after enrolment the person's other cookie is `401`.

**7. TS7ES08b:21: a pull that answers `stale` or `duplicate` must not fail the sign-in.**
- Sequence: the session is inserted; a delivery reads a full set after that and is applied; then the pull's `only` body, read earlier, is "older than the last complete set" (03a rule 1): `stale`. A builder who takes anything but `applied` as "could not be written" deletes a session whose copy is there.
- Smallest change: line 21: "failed means an error, `version_ahead`, or `unknown_tenant` after the second try; `stale` and `duplicate` are success".
- Test: apply a set holding the session with a higher version, then pull `only`: sign-in succeeds and the next request is `200`.

**8. TS7ES08a:35: nothing says what the home database being away answers.**
- EU: the library's `401` for a session it could not read becomes `503` (`auth/unavailable.ts` 1-8, 115-117). Region: if `regionSession` catches and returns null, or 03c:20 wraps the driver's error so `isDbUnavailable` (`packages/db/src/connection-failure.ts` 61-75) no longer knows it, the answer is `401` or `500`; on `401` the client drops the session and shows the sign-in page.
- Smallest change: one sentence in Interfaces: "the home database away is `503` through `isDbUnavailable`, never `401`", and 03c:20 "a connection failure is passed on unwrapped".
- Test: parity row with the home database's port closed: `503`, and after it opens the same cookie answers `200`.

**9. TS7ES08b:22 and Owns (12): sign-out with the platform away cannot work in the files owned.**
- `auth/unavailable.ts` 115 turns the library's success for `/sign-out` into the noted failure: `503`, no `Set-Cookie`. The file is only under Read, and `packages/server/test/auth/**` pins the EU behaviour.
- When the region holds no copy (the id is unknown, `session_end` takes an id) nothing was ended anywhere: a "signed out" answer would be untrue.
- Smallest change: add `auth/unavailable.ts` to Owns, "only where a copy was ended by `region.session_end`"; without a copy the answer stays `503`.
- Test: platform port closed: with a copy `200`, cookie cleared, next request `401`; without a copy `503` and the cookie kept; in an EU deployment unchanged.

**10. TS7ES09:20, 34: the control plane's route has no size limit and no limiter.**
- TS7ES05:22 and 38 give the regional route `readLimited` (1 MiB) and the route limiter; 09 names neither, and its Read list has no HOWTO section. Anyone can post large bodies or a flood of bad signatures at the EU's open route, each costing a full read and a signature check.
- Smallest change: line 20: "reads at most 1 MiB + 1 byte, behind the route limiter (a row in `OPEN_ROUTE_LIMITS`, `middleware/route-limiter.ts` 181), both before any database work"; name the limiter file and its test in Owns.
- Test: a body of 1 MiB + 1 byte and a flood of refused calls: no statement on the platform pool (`recording.ts`), `413`/`429`.

**11. TS7ES11:22, 35: some cases pass with a guard out, because two or three guards cover each other.**
- Case 13, "cannot revive a revoked session": an update of a row that is gone revives nothing; no rule can be removed to make it fail.
- Cases 2 and 6: the `where tenant_id`, the forced policy and `middleware/session.ts` 88 each refuse alone. Case 8: `touchDue` (`auth/signin-session.ts` 208) never calls `session_touch` for a support session, so the function's own refusal and the one-hour cap are not reached through a request.
- Smallest change: line 22: each layer is called directly, one row of the table per layer: `region.session_check` and `session_touch` by SQL; a forged support copy with an expiry 3 hours ahead (`region.apply`, `only`) refused at 61 minutes; a `touches` item for a support session; and for 13 the items of point 1.
- Test: the table of line 35 has one line per layer, each seen red.

**12. TS7ES11:40 (08c:21): a policy tightened in the region while the EU is away ends nothing, and the list does not say so.**
- `signin.policySet` stores the policy in the tenant's database and catches the failed apply (`procedures/signin.ts` 472-481, `applied: false`); the outbox handlers retry. A disabled single sign-on connection the same. Sessions the new policy refuses go on working for the whole outage, since copies have no age limit (C27). In the EU nobody works while the platform is away.
- Smallest change: add this line to the THREAT_MODEL list of TS7ES11:40 with its verdict; 08c:33 adds `signin.policySet` to the table of managing procedures with the answer it is meant to give.

**13. TS7ES08a:22: `getSession` has no tenant, and the workspace instance's filter is not repeated.**
- `getSession(request, auth)` gets no host; two callers besides `authenticate` have none to give in its signature (`middleware/network.ts` 99, `routes/signin.ts` 68). On the workspace's instance a session of another host is made null in the library's after hook (`auth/instance.ts` 705-709), which `regionSession` skips; `authenticate` repeats it (line 84), the other two callers do not.
- Smallest change: line 22: "`getSession` takes the host's tenant from its caller (all three have `host`); an instance made with `workspace` stays on the library path".
- Test: parity row on a workspace instance: the tenant's own-host session read through `routes/signin.ts` gives `none`.

## Looked at and found sound

- Order of refusals in `authenticate` and `rpc.ts` (session, workspace host, tenant, network, pending, membership, switched-off methods): the brief keeps it.
- Tenant A's cookie on tenant B's host; a platform-address session on a tenant host: no copy under that tenant, `401` as today.
- Support session: no touch (`touchDue`), one hour by `createdAt`, not extended by a report.
- A push repeated, cut off, or sent twice: totals are the region's day totals against `region_usage_seen`; touches only move later; `ended` deletes; one envelope orders touch before end.
- Cross-region reports: `expectFrom` and keys per region (09:20) close them, apart from point 1.
- A late older delivery after sign-out or removal: rules 3 and 4 of 03a hold; the `only` pull after a sign-in survives an older set (its `seen` is higher).
