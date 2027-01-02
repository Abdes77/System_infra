# TWS3S20 · Origin of an outcome (waits for TADI)

**Follow-up track TWS3B** (`SPEC.md` beside this brief). It starts when `main` holds tracks TWS3 and TADI: `packages/server/src/origins/record.ts` is there. Nothing of TADI is copied, merged from its branch or stood in for. This is the brief of the step as TWS3 planned it, corrected to the code TWS3 built.

## Outcome

Every lead a website brought has its origin, with the consent as it is at that moment, and a consent taken back reaches the origins in the same change. The browser test ends where it should: at the lead, with the campaign that brought it.

## Read

- the spec of track TWS3 as built, `autobuild/archive/TWS3/SPEC.md` once that run is archived, until then its `autobuild/SPEC.md` (not the older `autobuild/specs/TWS3/SPEC.md`): Q45.308 (*With TADI*), Q45.309 (4), "Contracts" (`onTakenBack`, Locks, Lists)
- packages/server/src/origins/ record.ts, sources.json, read.ts, and docs/HOWTO.md "Record where a record came from", as they are in the branch now; where they differ from the spec's block on TADI, the code wins and the report says it
- packages/server/src/sites/ outcomes.ts, visitor.ts, register.ts, consent/ visitors.ts and back.ts, visits/ outcome.ts and jobs.ts
- packages/server/test/isolation-jobs/sites.ts, packages/server/test/sites/consent/back-races.test.ts, packages/server/test/sites/register.test.ts; e2e/site-visits.spec.ts

## Owns

- packages/server/src/sites/consent/origin.ts (new); visits/jobs.ts or a file beside it (one job); one line in sites/register.ts (`onTakenBack('origins', …)`)
- packages/server/src/origins/sources.json (four entries) and their catalog texts
- packages/server/test/sites/consent/origin.test.ts (new), isolation-jobs/sites.ts (one entry), register.test.ts (`back:origins` in every process); e2e/site-visits.spec.ts, e2e/db.ts (additions); docs/DECISIONS.md (end)

## Interfaces

1. The job `sites.outcome-origin` on `site.outcome.lead { id }` (`recordSiteOutcome` and `changeSiteOutcome` of `sites/outcomes.ts` write that event already), queue `automation`, feature `core` (an origin needs none, and a company that lost the feature still has the lead), `account: 'records'`. In one `ctx.commit`, in this order: the outcome read **without a lock**; the visitor through `visitorNow`; the outcome locked and read again (another visitor or none now: with what stands there); `recordOrigin` on `lead_type_id`, `lead_record_id` with the source by `via`, source key the outcome's id, `at` the outcome's time; when advertising is on, `landingUrl`, `landedAt` and `referrer` from the visitor's newest visit with a landing (`site_visits.landing`, `started_at`, `referrer_host`, else the visitor's own `landing`, `landed_at`, `referrer_host`) and `country` from `site_visitors.country` (a visit has none), else all null; the outcome corrected (`denied`) and its landing emptied. The whole addresses are kept 90 days only (`KEPT` of visits/keep.ts).
2. Consent: `granted` only for a visitor who said yes to advertising (`yes` or `yes_over_signal`) and still says it; `unknown` for `not_asked`; `denied` else, also without a visitor. Without consent the campaign still arrives from the `utm` values.
3. TADI's own locks come after the outcome's, everywhere. A deadlock is run again as a net; the tests run with the retry off.
4. `onTakenBack`: `setOriginConsent(…, 'denied')` for each lead, in the withdrawal's own change, also for `forget` and for advertising alone. The list may be handed no lead, and a lead set after the withdrawal is not told of: its outcome is `denied` by then, and the job reads that. An origin of the same lead that came another way (an advertising form) is not this visitor's: if TADI's function takes the whole record, say so in the report and decide for the stricter side.
5. An event delivered twice, or a second outcome of the same lead: as TADI's rules say (a repeat writes nothing; two outcomes, two origins).
6. **The browser case**: a visitor arrives with `utm` values and a click id, says yes, and an outcome with a lead is made (by the form of TWS8 if it is here, else by `seedOutcome` of e2e/db.ts): the origin has the source, the campaign and `granted`; then the visitor refuses: `denied`, and nothing else of the visit is left. A visitor from `US`: `unknown`.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/origins packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts` passes: each `via`; each consent; taken back before the job, between any two of its statements, and after it: never `granted` at the end and no deadlock; a lead that was deleted; a sale whose lead comes later; the job killed and run twice; company B's outcome under the same id; `back:origins` in all four processes.
- `pnpm test:e2e e2e/site-visits.spec.ts` passes three times in a row; the time it adds is in the report.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass. No server is left.

## Lines for docs/DECISIONS.md

- a visitor who was not asked gives an origin with the consent `unknown`: nobody said yes, so nothing derived from a person's address leaves for a platform (TADC's rule for `unknown`).

## For the reviewer

You did not see the work and try to break it. End with an origin that says `granted` for somebody who refused or was never asked. Give a lead another person's origin. Read what `recordOrigin` keeps for each consent against what this job hands it. Does the browser test turn red when the job is switched off?

## Out of scope

Changing anything under packages/server/src/origins/ but the four entries; sending results (TADC).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. Other tracks are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of the report TWS3S01.md of track TWS3 names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S20: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S20` (the script of track TWS3; the chain session of TWS3B sets its own where it differs). **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/i18n packages/ui packages/blocks packages/builder packages/runtime packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
