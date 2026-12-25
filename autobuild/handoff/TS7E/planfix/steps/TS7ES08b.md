# TS7ES08b · Copies follow what happens in the region

## Outcome
Signing in, signing out and member changes made in the region count there at once, and a copy that cannot be written never keeps out a person whose requests are not answered from copies (Q31.67, second half; design 2.28).

## Read
- autobuild/SPEC.md "Corrections" C4, C11, C22, C28; docs/design/part-31.md 2.28
- packages/server/src/auth/signin-hooks.ts (`sessionCreateHooks`), auth/instance.ts (`databaseHooks`, the organization hooks, the sign-out route), auth/unavailable.ts, auth/signin-apply.ts, auth/members.ts; packages/server/src/procedures/{signin,members}.ts, routes/handoff.ts
- packages/server/src/regions/{session,sync-sweep}.ts; `RegionSnapshot` in packages/db/src/contract.ts

## Owns
- packages/server/src/regions/copies.ts (new); the places that call it (auth/instance.ts, auth/signin-apply.ts, procedures/signin.ts, procedures/members.ts, routes/handoff.ts, the hook's end), cron.ts (the four handlers of sign-in), scim/provision.ts, custom-domains.ts; auth/unavailable.ts (sign-out only, see below); auth/router.ts (the ended cookie); auth/index.ts and regions/session.ts (the ended session)
- packages/server/test/regions/copies.test.ts

## Do not change
- the order and rules of `sessionCreateHooks`; packages/*/test/contract/**; packages/server/test/auth/**

## Interfaces
- `pullCopies(tenantId, kinds, only?)`: in a regional deployment with a home database (whatever `REGION_READS` says), reads `platform_api.region_snapshot(appRegion(), …)` and gives it to `region.apply` as an envelope with a new id, `from` the control plane, `to` this region. The region writes its copies only this way, with the platform's version, so a local write and a delivery cannot disagree. On `unknown_tenant` it pulls `tenant` first and tries once more. In the EU it does nothing.
- Called after: a session was created and passed the after hook (`sessions`, `only` that one); invitation accepted, member added, removed or changed by the directory (`members`, `revocations`); sessions ended by an administrator, by a new authenticator (`signin_sessions_end_weak`), a password reset, the directory or a domain taken away (`revocations`); a policy or single sign-on rule applied, by the procedure or by its handler in cron.ts (`sessions` and `revocations`: it also shortens limits of sessions that go on); a billing or domain change made from the region (`tenant`).
- A sign-in whose copy could not be written fails, and its session is deleted, **only when this tenant is read from the copies** (`readsCopies()` and the switch), since its next request would be `401`. For any other tenant, and after any other change, a failed pull is logged (`region.pull_failed`) and the work goes on: the delivery brings it within a minute. Could not be written means an error, `version_ahead`, or `unknown_tenant` after the second try; `stale` and `duplicate` are success: a newer set that holds the session was applied meanwhile. A person's sessions in **other** tenants end there within a minute, by the delivery.
- Sign-out: `region.session_end` first, then the library. With the platform away and a copy ended (now, or before: `session_ended`) the person is signed out all the same: auth/unavailable.ts, which today answers `503` and clears nothing, lets the library's answer stand, and the push ends the platform's row later (TS7ES09). Without a copy nothing was ended: `503` as today. `session_end` failing: `503` where copies are read, else the library goes on.
- An ended session is ended everywhere in the region from that moment, although its platform row stands until the push. In a deployment with a home database auth/router.ts asks `region.session_ended` for the cookie of a tenant host and, when true, takes the cookie out of the request before `beforeLibrary` and the library see it (`/sign-out` excepted); `getSession` on the platform path treats such a session as none, so switching the tenant back to the platform brings nobody back. The home database away: `503`. The EU asks nothing.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES08b: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- A missing, empty or unfit variable never stops a hosted app from starting. Each new variable goes into .env.example with one sentence. No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/server/test/auth packages/server/test/regions packages/server/test/background packages/server/test/domains packages/server/test/network packages/server/test/notifications packages/server/test/portal packages/server/test/procedures packages/server/test/scim packages/server/test/sso packages/server/test/handoff.test.ts packages/server/test/custom-domains-safety.test.ts packages/db/test/contract packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm kpi:k1 --gate` (the isolation suite, all of it), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch E and proven by TS7ESVE: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch E` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- copies.test.ts: sign-in by code at the workspace address, hand-off, support session, replaced session (enrolment), sign-out, each member and policy change: the next request of the affected person in the region answers as it would in the EU, with no delivery running; an old delivery arriving afterwards changes nothing back. After `policySet` with a shorter idle limit the copy has the new `idle_seconds` and `expires_at`; after a password reset and after enrolment the person's other cookie is `401`; a set with a higher version applied between a sign-in's insert and its pull: the sign-in succeeds and the next request is `200`
- the home database is set and empty: sign-in works while reads come from the platform, for all and for one tenant switched back; with copies on it pulls `tenant` first and works; with copies on and the home database away it fails and leaves no session
- sign-out with the platform's port closed: `200`, the cookie cleared, the next request `401`, and still so after the platform is back and a whole round is delivered before any push; without a copy `503` and the cookie kept; in the EU unchanged
- the same signed-out cookie, fresh sign-in, platform back, no push yet: `accept-invitation` with an open invitation, `two-factor/enable` and `get-session` give `401` or null, `auth.session` and `auth.member` have no new row; again with the tenant switched to platform reads, and again after the push; red without the router's question, and without `getSession`'s
- the frozen session tests, `pnpm test packages/server/test/auth packages/server/test/regions packages/server/test/handoff.test.ts`, `pnpm test:contract packages/server/test/contract` exit 0
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0

## Out of scope
What a person sees while the platform is away (TS7ES08c); the push (TS7ES09). Regional copies of the members or billing screens.

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- Search for each place that inserts, updates or deletes a session or member (`git grep` on the `auth_` and `signin_` functions): is its effect in the region at once or within a minute, and is the choice right for a removal?
