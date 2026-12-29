STATUS: DONE

TS7BS06 Signing up in a region: `signup.regions`, `signup.start` with `region`, `tenants.create` with `region`, texts.

Built: `regionsOffered(api)` in `packages/server/src/regions/offered.ts` (exported from `@erp/server`), used by all three
procedures; `signup.regions`; the optional `region` of `signup.start` and of the staff `tenants.create`; six catalog texts.
No screen, no feature key. Rule 14: nothing searched (brief: nothing generic). The deferred screen is in `autobuild/UI_DEFERRED.md` already.

## Done when

Verify: exit 0 in 1425 s
- `pnpm verify` (`.tmp/ts7b-verify.log`), second full run: `Test Files 1536 passed | 26 skipped (1562)`, `Tests 59388 passed | 48 skipped (59436)`, `verify: ok in 1425.0 s`. The first full run (exit 1 in 1375 s) failed one test, caused by this step: `packages/api-contract/test/contract.test.ts` wants every procedure in the table of ARCHITECTURE section 10. Fixed by adding the name there (see Deviations). Nothing under packages/ changed after that first run.
- `pnpm test packages/server/test/signup/region.test.ts`: 11 passed, exit 0. Covers one and two open regions; an open region without a hosting project (closed in both calls, one log line, back once its project id is set); absent, `eu`, `na`, closed, unknown, empty, `ca`, upper case; closed between the two calls (a database trigger closes it on the insert) and any other failure: no Checkout, no code mail, no funnel event; no signup row after a refusal; stored region before and after payment; a trial with a card and a card-less one with `na`; signed out is 401.
- `pnpm test packages/server-admin/test/tenants/region.test.ts`: 5 passed, exit 0. `na` open, closed, absent, without a hosting project, closing in between; a refusal leaves no signup and no user (the case of closing in between: see Deviations).
- `pnpm test packages/server/test/signup/signup.test.ts packages/server/test/signup/trial-cardless.test.ts packages/server/test/billing-stage/matrix.test.ts`: 29 passed, exit 0. `pnpm test packages/i18n/test`: 8 passed, exit 0.
- `pnpm test packages/server/test/isolation/regions.test.ts`: 3 passed, exit 0, with the new case `regions: signup.regions names only open regions, and signup.start with a closed one is VALIDATION and leaves no signup`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2526 cases, 0 failed; ... tenant procedures covered 226 of 226 ...)`, 225 before. Run before the last edits, which were a comment in `signup.ts`, one name in `matrix.test.ts` and documents; the isolation suite ran again inside the full verify. The three generated cases `tenant procedure signup.regions` also pass alone.
- docs/DECISIONS.md: seven `TS7BS06:` lines; the first two are when the region is stored and that a refusal comes before the signup row.

Deviations:
- `packages/server/test/billing-stage/matrix.test.ts`: `'signup.regions'` was added in TWO lists, not one. Besides "app-scope procedures", the case "classifies the procedures the design names" has a list of reads and expects `change` of every procedure outside it, so a procedure with `effect: 'read'` fails until it is named there. Two names added, no assertion changed or removed.
- `docs/ARCHITECTURE.md` section 10, row `signup`: `regions` added (one word); `packages/api-contract/test/contract.test.ts` compares the contract with that table.
- Catalog namespace: `billing`, not `auth` or `shell`: that is where `signup` is. Keys: `billing.signup.region.title|hint|closed`, `billing.regions.name.eu|na|ca`.
- `tenants.create`: when the region cannot be stored after `signup_create_staff` (closed in between, or any failure), the new `paid` signup is deleted, else it would hold the name in the wrong region. An owner user made a moment before stays in that one case; the ordinary refusal comes before the user is made.
- `signup.start`, region closed in between: a `started` signup row stays, with region `eu`, as an abandoned one; its id is answered to nobody and it has no code and no Checkout.

Skipped: none.

Flaky: none.

For docs: ARCHITECTURE section 12 (signup) and the staff section: `signup.regions` answers `{ regions: { id, default }[] }` through `regionsOffered(api)` (`packages/server/src/regions/offered.ts`, exported from `@erp/server`): the ids of `regions_open` whose client hosting project this process can use, `eu` never left out for that; `signup.start` and `tenants.create` take `region` (absent: `eu`), refuse with `VALIDATION` `{ path: 'region', code: 'region_closed' }` before a signup exists, and store it with `signup_set_region` before the code or the Checkout, or before `provision`. The section 10 row is already updated. ARCHITECTURE's row of `platform.signups` does not name the column `region`. RUNBOOK: log line `regions.hosting_missing {"region":"<id>"}`, once per process and region: the region is open, but `hostingFor(<id>).available()` is false in this deployment, so nobody can choose it.
For HUMAN_TODO: before North America is opened in `platform.regions`, set `HOSTING_PROJECT_ID_NA` and `HOSTING_API_TOKEN` on both the EU client project and the admin project; until then `na` is offered in neither, and the log says `regions.hosting_missing`.
For THREAT_MODEL: a signup that can be paid or tried always carries the region that was chosen (stored before the code and the Checkout; a failure to store it ends the call); `signup.regions` tells a signed-in user the ids of the open regions only, never a closed one, a project or a setting; the log line holds the region id only.
