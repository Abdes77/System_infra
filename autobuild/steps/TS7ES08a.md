# TS7ES08a · Sessions are checked in the region

## Outcome
In copies mode a request's cookie is checked against the regional copy: same answers as today for every kind of session, no question to the platform database (Q31.67, first half; design 2.28).

## Read
- autobuild/SPEC.md "Corrections" C3, C11, C17; docs/design/part-31.md 2.28; docs/contracts/tenancy.md §6.1 to §6.9
- packages/server/src/middleware/session.ts; packages/server/src/auth/index.ts (`getSession`, `signinSwitchedOff`), auth/signin-session.ts, auth/instance.ts (cookie names, `authSecret`)
- the library: `createAuthEndpoint` of `better-auth/api`; `getSignedCookie` in better-call's `dist/context.mjs` and its use in better-auth's `dist/api/routes/session.mjs`; auth/handoff.ts (`instanceOf(auth).$context`)
- `git grep -n "getSession(\|authenticate(" packages/server/src`: every caller

## Owns
- packages/server/src/regions/session.ts (new); packages/server/src/middleware/session.ts; packages/server/src/auth/index.ts (the branch only); middleware/network.ts and routes/signin.ts (they pass the host's tenant)
- packages/server/test/regions/{session,session-parity}.test.ts; docs/contracts/tenancy.md §6.10 (§6.4 is taken), tools/contract-frozen.json, docs/DECISIONS.md

## Do not change
- packages/*/test/contract/**, packages/server/test/auth/**, packages/server/test/regions/eu-statements.test.ts; the sign-in library's routes

## Interfaces
- `regionSession(request, tenantId)`: the cookie's token by the library's own reading: a server-only endpoint made with `createAuthEndpoint`, called directly with the request's headers, returns `ctx.getSignedCookie(name, secret)` (tried by the planner: works, asks nothing), with name and secret from `(await instanceOf(auth).$context)` (`authCookies.sessionToken.name`, `context.secret`: not `authSecret()`, which differs with `BETTER_AUTH_SECRETS`). Not `getSessionCookie` of `better-auth/cookies`: it takes other names and the last of two cookies. This `cookieToken(request, auth)` is exported for TS7ES08b. Then SHA-256; `region.session_check`; then the same rules in the same order as `getSession`, by calling the same functions (`readSessionSignin`, `sessionState`, the support session's one hour, the total limit, `touchDue`). No second copy of a rule. What main asks after `authenticate` stays there and reads the copy by itself: `signinSwitchedOff` (middleware/rpc.ts) with the tenant's features and `held` of the tenant state, and the saved policy and the network list, which hold whatever the tenant's features are (J-3) and lie in the tenant's own database.
- A due touch (`touchDue`) is `region.session_touch`, which decides by the database's clock; a touch that moved nothing is no refusal of the request. The home database away is `503` through `isDbUnavailable`, never `401`: on a `401` the client drops the session.
- `getSession(request, auth, tenantId?)` takes the host's tenant from its caller (all three have it: `authenticate`, which connectors/oauth/callback.ts and middleware/rpc.ts call with the host, middleware/network.ts, routes/signin.ts); without it, and on an instance made for the staff workspace's host (it refuses sessions of other hosts in its own hook), it is the library as today. It uses the copy when the request's host is a tenant with `tenantReadsCopies(tenantId)` (TS7ES07a), never by `readsCopies()` alone: before `pnpm region:switch` has written the switch, everybody without a copy would get `401` and lose the session; for the platform address and every other tenant the library as today. `authenticate` takes the membership from the same row: no `listMembers` call. `heldSession` of middleware/network.ts asks the library itself and stays so: it runs only before the library's own routes, which need the platform anyway. Order unchanged: session, host, network, pending, membership.
- The answer's `AuthSession.token` stays the cookie's token, since procedures use it.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES08a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES08a.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch (order 1263; ORCHESTRATOR_NOTES.md, "Batches"). While you work, run your own test files. When all below holds and no file but your report will change any more: `node autobuild/steps/ts7e-batch.mjs run TS7ES08a`, nothing heavy beside it, then `node autobuild/steps/ts7e-batch.mjs wait TS7ES08a` until it has ended. It runs `pnpm kpi:k2 --gate` alone, then typecheck, lint and check in one lane and beside them all tests of packages/server and of every package that uses it, declared or by a path (20 folders and tools, listed in ORCHESTRATOR_NOTES.md; packages/db, packages/jobs and every contract test among them): 91 % of the time of all tests. It must end with exit 0, with no test skipped that was not skipped before (autobuild/steps/ts7e-tests.json) and no file left out; copy its line `Packages: exit 0 …` into the report. The gate takes this run while no file but the report and the review changed, and makes it again otherwise. A command named below that this run contains needs no second run. The full `pnpm verify` is owed by batch F and proven by TS7ESVF: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch F` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then make the run once more; when it is red again, stop and report BLOCKED
- session-parity.test.ts runs one table of sessions through both paths and compares status and body: none, bad signature, unsigned, signed with another secret, other cookie name (each row in development and production cookie settings: without `__Secure-` in production, with it in development, `erp-session_token`), two cookies of the name (good then bad, bad then good), a signature of 43 characters, a value without `.`, expired, no total limit and 91 days old, past total limit, pending, insufficient (authenticator, no second factor), support session at 59 and 61 minutes, workspace host, network refusal, method switched off, not a member, removed member, tenant A's cookie on tenant B's host in one home database, a changed name, a session of the tenant's own host read by routes/signin.ts on the staff workspace's instance. And the home database at a closed port: `503`, and the same cookie `200` after it is back
- session.test.ts: `REGION_READS=copies` and no key `reads`: a platform session without a copy is `200` (red with `readsCopies()` alone); `me.get` gives the same `methods` and `authenticatedAt` as in the EU; after a policy shortened the idle limit no touch passes it; a server clock 5 s ahead signs nobody out; the frozen cases of session-tenant and session-handoff in a North American deployment; the cookie is one the library itself set, with a normal and a remembered sign-in, in development and production cookie settings
- a touch moves the copy at the same moments as the platform path (a moved clock); 20 requests at once move the expiry once (the value, not the count of rows, which is one anyway)
- in copies mode a signed-in request sends no statement on the platform pool (`recording.ts`)
- `pnpm test:contract packages/server/test/contract`, exits 0; tenancy §6.10 with its `- CONTRACT` line; `pnpm kpi:k2 --gate` exits 0

## Out of scope
Writing copies at sign-in, sign-out and member changes (TS7ES08b).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not `ts7e-batch.mjs run`, a `kpi:` command or the full `pnpm verify`; and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The gate after you takes the builder's run when you changed no file but your report; a correction of yours, also in docs/, makes it run the packages again. The batch's last step runs the whole.
- Go through `getSession` and `authenticate` line by line: is each refusal there in the regional path, in the same order? Forge a cookie. Take a session of another host, tenant, secret and cookie name.
