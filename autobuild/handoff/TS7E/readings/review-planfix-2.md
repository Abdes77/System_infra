REVIEW: CHANGES

Read only: no test, pnpm command, database or server was run. "Read" = seen in the file named; "inferred" = concluded from it. Paths P/ = /home/user/System_infra/packages/. 1 MUST, 9 SHOULD.

# Second round (01 to 07b, 09, 11, VB, VF, SPEC, plan.json)

## MUST
**M1. 03a:39, rule 9, the `set` clause: an older count overwrites a newer one on the platform.**
Read: "A `set` metric whose copy differs from `pushed`: `pushed` is emptied"; `limits.measure` and the daily sweep write seats, records and storage with `usage_add(… set: true)` (P/server/src/usage-sweep.ts:112-115), which goes to the platform while the tenant is switched there (07a:20). RUNBOOK 13:18 orders exactly that switch, followed by a round.
Sequence (inferred): on copies the region counts seats 10 and pushes 10. Switched to `platform`, the next count writes 12 there. The next `tenant` body has 12, `pushed` is 10, so it is emptied; the push sends the old 10 under a new time over 12. Billing and quotas read 10 until the next count.
Change: "A `set` metric: `pushed` is emptied only when the body has **no row** for that day and metric; one that differs is left to the next count." Test in 03a:59: copies, count 10, push, switch to platform, count 12 there, a round, a push: the platform keeps 12. MUST because the rule lies in a migration that is protected after its step.

## SHOULD
**S1. 04:30 - order of the two settlements.** `region_pending_done` is named before `region_setup_done`. A crash between them leaves the setup `waiting` without a pending row; `provision` then claims nothing and answers `region_waiting` until the hourly round. Change: `region_setup_done` first, then `region_pending_done`.

**S2. 07a:20, 09:35 - a webhook held back by an unknown host uses up its attempts and is late.** Read: the attempt is claimed and counted before `sendWebhook` asks `isOwnHost` (P/server/src/jobs/webhooks-deliver.ts:185-190, webhooks/deliver.ts:116, 460); the waits are 1 min, 5 min, 30 min, 2 h, 6 h, 15 h (deliver.ts:37), then `failed`. Inferred: after an outage of 10 hours the event goes out about 13 hours after the platform is back; after more than 24 hours it is lost. "Sent once it is back" is not true then.
Change 07a:20: "asked before `claimAttempt`; without an answer no attempt is claimed and the job looks again after 60 s (`again`)". The check in `sendWebhook` stays.

**S3. 10a:28 with 06b:24 - a closed tenant whose setup was only announced keeps `region:status` at exit 1.** It is never resumed (`closed`), but "setups waiting" counts it for as long as the tenant exists. Change: count setups of active tenants only.

**S4. `last_push` (heartbeat, 09).** A push pass that is not configured (no `REGION_SIGNING_KEY`) must not set it, else the heartbeat stays green while nothing is reported. One sentence.

# Batch E (07c, 08a, 08b, 08c)

## SHOULD
**S5. 08c:21 - the check of the list of reading functions cannot go red.** Read: "none is `volatile`, or it has its reason". Nearly all reading functions of `platform_api` are declared without a word, so they are `volatile` (`resolve_host`, `tenant_runtime`, `auth_session_by_token`, `auth_member_list`, `signup_get`, `usage_now`, about 40 by a scan of the migrations; only `billing_state` was made `stable`, 0645:27). So nearly every entry needs a "reason", and a write put in by mistake looks like all the others; migrations are closed to 08c. That is the way a write becomes "try again".
Change: "the test reads `prosrc` of each listed function, and of the functions it calls: no `insert`, `update`, `delete`, `merge`, `for update/share`, `nextval`, `set_config`, advisory lock; red with `auth_verification_delete` or `signin_session_touch` put in the list". And: a `select` that names no `platform_api` function, or any other function with an effect, is a write.

**S6. 08c:21 - the exception for the limiter's counts hangs on the wrong mark.** Read: `counters` is a word of auth/unavailable.ts used for one connection (auth/instance.ts:494). `countRequest(authDb(), …)` is called without it in sso/identity.ts:301, ai-limit.ts:26, inbox/channels/store.ts:1041 and 1733, inbox/widget/limits.ts, procedures/knowledge.ts:147, procedures/notifications.ts:62; the same connection also carries deletions of codes. By the brief these callers answer `500` in a stall, the link code of a single sign-on among them. None lets a call through uncounted: each throws.
Change: "the exception goes by the function, `platform_api.auth_counter_hit`, on whatever connection". Add that link code to the table of 08c:34.

**S7. 08c:21 - a `begin` without an answer.** Read: `authDb().transaction` and platform-api.ts:657 open with `begin`; `started` is still false when it fails (platform-api.ts:1498-1511), and the driver limits `begin` too (README 719). The runner never sees that text, so `QUERY_TIMEOUT` stays unknown and is `500`, although nothing was changed. Change: "a `begin` without an answer counts as never sent: `503`; everything after it is as `markInTransaction` says".

**S8. 08c:21 - the pool's key.** Read: `pools` is keyed by the URL alone (platform-api.ts:151-166), and `env` comes with each call. Inferred: where one process plays the EU and a region (`twoRegions`), the first caller decides the limits for both, and "an EU pool has no limit" passes or fails by the order of the cases. Change: "the key holds the URL and whether the limits apply".

**S9. 08b:22 - sign-out reads one of two cookies.** Read: 08b:23 takes out every cookie of the name, but leaves `/sign-out` alone, and `cookieToken` (08a:20) gives the first. Sequence (inferred): the first cookie is an ended one, the second a live one: "ended before" is true, the answer is `200`, and the live session goes on in the store. Change: "sign-out ends the copy of **every** validly signed cookie of that name; `200` only when none of them is left live". Case "an ended cookie before a live one" in 08b:36.

## The questions asked
**Sign-out with the platform away: sound but for S9.** Somebody else's session cannot be ended: the token must carry the library's signature (`getSignedCookie`), and the copy is looked up under the host's tenant. Another origin is refused before the router (middleware/common.ts `originStage`, exact hostname, so a sibling workspace too). No other route loses its limit: the condition is the exact `POST /sign-out`, after the library threw. Not counting these is acceptable: each needs a signed cookie and costs two short calls of the home database; without a copy it stays `503`. An unanswered deletion after a copy was ended counts as `changed`, so the library's own answer, which clears the cookies, stands.
**Unanswered writes: right in principle**, open S5 to S8. No sign-in or code attempt goes uncounted: a count that fails refuses the call. The EU's pool is unchanged in production (S8 is about tests).
**The driver (postgres 4.2.0, read in src and README): the three options exist and mean what the brief says.** `queue_timeout` rejects unsent, also `begin` and `reserve` (pool.js:199-211); `query_timeout` counts from the call, the wait included (pool.js:78, 120-125; inside a transaction from the sending); `cancel_timeout` 2 closes a silent connection, so a statement ends after at most about 7 s, under the 10 s. For the builder: up to 100 statements share one connection (`max_pipeline`), so in a stall most calls count as **sent**, not as waiting; the case "waited for a connection only" of 08c:34 needs all four held by transactions.
**Corrected as proposed and closed:** M2, M3, S2 to S6, S7 and S8 of batch E.
