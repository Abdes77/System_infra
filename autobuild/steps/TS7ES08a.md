# TS7ES08a · Sessions are checked in the region

## Outcome
In copies mode a request's cookie is checked against the regional copy: same answers as today for every kind of session, no question to the platform database (Q31.67, first half; design 2.28).

## Read
- autobuild/SPEC.md "Corrections" C3, C11, C17; docs/design/part-31.md 2.28; docs/contracts/tenancy.md §6.1 to §6.9
- packages/server/src/middleware/session.ts; packages/server/src/auth/index.ts (`getSession`, `signinSwitchedOff`), auth/signin-session.ts, auth/instance.ts (cookie names, `authSecret`)
- the library: `packages/server/node_modules/better-auth/dist/cookies` and the helper `better-call` exports for signed cookies
- `git grep -n "getSession(\|authenticate(" packages/server/src`: every caller

## Owns
- packages/server/src/regions/session.ts (new); packages/server/src/middleware/session.ts; packages/server/src/auth/index.ts (the branch only)
- packages/server/test/regions/{session,session-parity}.test.ts; docs/contracts/tenancy.md §6.10 (§6.4 is taken), tools/contract-frozen.json, docs/DECISIONS.md

## Do not change
- packages/*/test/contract/**, packages/server/test/auth/**, packages/server/test/regions/eu-statements.test.ts; the sign-in library's routes

## Interfaces
- `regionSession(request, tenantId)`: the cookie's token by the library's own helper, signature checked with `authSecret()` in constant time; SHA-256; `region.session_check`; then the same rules in the same order as `getSession`, by calling the same functions (`readSessionSignin`, `sessionState`, `signinSwitchedOff`, the support session's one hour, the total limit, `touchDue`). No second copy of a rule.
- A due touch is `region.session_touch` with the expiry `signin_session_touch` would give; never for a support session. The function cuts it to the limits by the database's clock; a touch that moved nothing is no refusal of the request.
- `getSession` uses it when `readsCopies()` holds and the request's host is a tenant that is not switched off; for the platform address and a switched-off tenant the library as today. `authenticate` takes the membership from the same row: no `listMembers` call. Order unchanged: session, host, network, pending, membership.
- The answer's `AuthSession.token` stays the cookie's token, since procedures use it.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES08a: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES08a.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- `pnpm verify` exits 0: one full run by the builder, in the background with its output in `.tmp/ts7e-verify.log` and nothing beside it, and the report has a line that starts `Verify: exit 0`. A failing test your change cannot touch: run it alone, note it under `Flaky:`, run the full verify once more; when another such test fails then, stop and report both
- session-parity.test.ts runs one table of sessions through both paths and compares status and body: none, bad signature, unsigned, signed with another secret, other cookie name, expired, past total limit, pending, insufficient (authenticator, no second factor), support session at 59 and 61 minutes, workspace host, network refusal, method switched off, not a member, removed member, tenant A's cookie on tenant B's host in one home database, a changed name
- session.test.ts: `me.get` gives the same `methods` and `authenticatedAt` as in the EU; after a policy shortened the idle limit no touch passes it; a server clock 5 s ahead signs nobody out; the frozen cases of session-tenant and session-handoff in a North American deployment; the cookie is one the library itself set, with a normal and a remembered sign-in, in development and production cookie settings
- a touch moves the copy at the same moments as the platform path (a moved clock); 20 requests at once make one touch
- in copies mode a signed-in request sends no statement on the platform pool (`recording.ts`)
- `pnpm test:contract packages/server/test/contract`, `pnpm test packages/server/test/auth packages/server/test/request-path` exit 0; tenancy §6.10 with its `- CONTRACT` line; `pnpm kpi:k2 --gate` exits 0

## Out of scope
Writing copies at sign-in, sign-out and member changes (TS7ES08b).

## For the reviewer
- You did not see the work. Run the commands of "Done when" but neither the full `pnpm verify` nor a `kpi:` command (the gate runs what it needs); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Go through `getSession` and `authenticate` line by line: is each refusal there in the regional path, in the same order? Forge a cookie. Take a session of another host, tenant, secret and cookie name.
