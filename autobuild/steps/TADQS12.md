# TADQS12 · Fable review: sign-in, isolation, permissions

> TADQS07 corrects the paths of TADS in this brief.

- Requirements: Q41.1541, Q41.1542, Q41.2301, Q41.2302, Q41.2304, Q41.2306. Needs TADQS11. It is itself the independent review `docs/REQUIREMENTS.md` section 12 asks for: you did not see the work.
- The orchestrator reads this week's Fable usage first and puts it in the prompt. At 70 % or more, or when it cannot be read: it sets this step to `opus`, `high` in the plan (`replan`), writes the line
  `| TADQ | TADQS12 | ... |` into `autobuild/FABLE_OWED.md`, and the merge does not wait.

## Outcome

A verdict on the places where a mistake reaches another tenant, a person's sign-in or a right. You change no file but your report; TADQS13 repairs.

## Read (these files and nothing more; not the whole diff)

- `autobuild/SPEC.md`, the requirements above; `autobuild/steps/TADQ-common.md`, section 3
- `packages/server/src/connectors/types/google-business.ts`; the lines with `internal` in `connectors/registry.ts`, `connectors/call.ts`, `procedures/connections.ts`; the line of the skipped renewal in `jobs/connections-oauth-refresh.ts`
- `packages/db/migrations/tenant/4195_ads_business_profiles.sql`
- `packages/server/src/procedures/advertising/business-profile.ts` and the staff one in `packages/server-admin/src/procedures/advertising/`; their rows in the matrix and `packages/server/test/isolation-inputs/advertising-business-profile.ts`
- `packages/server/src/advertising/business-profile/{store,states,read-job,copies,forget,request}.ts`; `tenantsClose` in `packages/server-admin/src/procedures/tenants.ts`; `packages/server-admin/src/lifecycle/business-profiles.ts`

## Owns

- `autobuild/reports/TADQS12.md`

## Ask at least

1. Can anybody but the source `schedule`, or `test` with `list_accounts`, get an answer of the three operations, today or by a source added tomorrow?
2. Can `refresh`, `choose` or the job act on a connection, location or row that is not this tenant's, also when ids are swapped between two calls, another Google
   account signs in on the same connection, or the row is made anew?
3. Is there any request to Google's revocation, any scope besides `business.manage`, any request that is not GET, any place a token can show?
4. Do the lost sign-in, `invalid_grant` and `oauth_not_configured` each end as the table "States" says?
5. Who can see facts: a member without the grant, staff, an API key, a portal user? Does staff's `refresh` tell more than a state?
6. After a closing, by `tenants.close` or by the billing: is there an order of calls that leaves a text? Are both planner tables (`ads_briefs`, `ads_planner_state`) in `PROFILE_COPIES` when the port exists,
   and does every reason in `COPY_EXCEPTIONS` hold? Can closing tenant A touch tenant B?

## Done when

- the report says for each question what was read (file and line) and the answer; each fault is a line `Finding <n>: <high|medium|low>: <file>:<line>: <what, how it is used, what would close it>`; the line `Findings: <number>` or
  `Findings: none` stands in it
- the report has the whole lines `Ran on: fable` (or `Ran on: opus`) and `Fable usage: <n> %` (or `Fable usage: unreadable`)
- `node autobuild/steps/tadq-checks.mjs fable TADQS12` exits 0; `git status --short` shows no file of yours but the report

## Out of scope

- Style, speed, the mapping of facts, the planner's order of belief, tests that are merely missing without a way to do harm.
