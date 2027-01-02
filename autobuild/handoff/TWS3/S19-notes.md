# TWS3S19: documents written ahead; what is left for the step

Worktree /tmp/claude-0/s/507423376814/scratchpad/docs19, uncommitted. Changed: docs/{ARCHITECTURE,BUILD_REPORT,DECISIONS,HOWTO,HUMAN_TODO,RUNBOOK,THREAT_MODEL}.md, e2e/README.md, autobuild/FINDINGS.md; new autobuild/specs/TWS3B/{SPEC.md,TWS3S20.md,TWS3S21.md}.
Run here, exit 0: tools/checks/owner-docs.mjs, runbook.mjs, report.mjs --extras, frozen.mjs --reviewed, no-crm-code.mjs.

## Left for the step

(a) docs/RUNBOOK.md, "Website visitors: switching off, marking own domains, forgetting a person" > "A person asks the company to be forgotten": try it once on the local stack. No part of a website writes an outcome in this branch, so seed one (`seedOutcome` of e2e/db.ts) for a visitor and a lead. Names were read from apps/client/src/views/websites and en.json.

(b) Run:
- docs/RUNBOOK.md, "Website visitors after a restore of a whole database": the shell loop and forget-again.sql are NEW and UNTRIED. Try on erp_test: `\copy` under row security, whether erp_migrator may make temp tables there, the `\copy ... from` inside the file, the insert into tenant.site_consents.
- docs/HOWTO.md, the four new recipes: `pnpm test packages/server/test/sites`; `node tools/checks/site-script.mjs`; `pnpm test packages/site/test/client packages/server/test/sites/visits`; `pnpm test packages/server/test/sites/consent`; `node tools/kpi/sites.mjs --only KWS11 --gate`; `pnpm test packages/server/test/sites/visits/steps.test.ts`. The two code fragments are not type-checked.
- Brief "Done when": `node tools/verify.mjs --only check` (needs node_modules), and the four checks again.

(c) docs/BUILD_REPORT.md, "Final build, track TWS3": every `S18-READING` (7 table rows: KWS11, KWS12 three rows, K1, K2, K4; and the first bullet under the table: S18's commit and date). Present numbers: KWS11 from KPI_LOG row TWS3S18, KWS12 from row TWS3S16, K4 from the latest S083 row, K1 and K2 from autobuild/kpi.json (KPI_LOG has no row for them). Change the verdicts if S18 reads otherwise. Then autobuild/reports/TWS3S19.md (it replaces nothing of S18's). Done item 2 evidence: privacy text keys `legal.visits.cookies|time` in packages/site/locales/en.json, `KEPT`/`LATE_MS` in sites/visits/keep.ts (keep.test.ts compares), cookie ages in consent/routes.ts (365/400), clause 5.1 (25 hours).

## For the chain session: (copy into the report)

- **TWS15 adds one step**: a job in tenant one for each signup of a company, whether it came by the website or not, with `siteId` and `visitorId` from the token TAB5 reads at `signup.start` when there is one, else null; and one job on the platform's own events that records `first_use`, `payment`, `renewal` and `cancelled` with the id of the event as `sourceId` and the new company as `subjectId`. On `signup_missing` the job comes again; it never ends as done. Never inside the signup or the payment itself. It runs the signup job a few minutes after the signup; the visitor's id comes from `visitorOf(request, site)`, never from a field of the request. Until it is built, signup, first use, payment, renewal and cancelling are NOT tracked.
- **TWS13 adds one line** to its figures: steps by version, campaign and day, with amounts by currency, read from `tenant.site_steps` beside `site_visits`; it extends `siteVisitors.figures` instead of a second procedure. A new member of the answer is read for `told`, never for the chosen days.
- **TWS8, TWS2, TWS10, TWS17**: order of locks: visitor first; a job reads its row without a lock, calls `visitorNow`, then locks and reads the row again (docs/HOWTO.md, "Keep a visitor's trace on a website"). A table naming a visitor needs its line of `onConsentBack` and its part in `agedVisitors`. Each runs its consent cases against the real visitor when it merges. `form:` and `sent:` need nothing from a form. Until one of them records outcomes, *Forget a visitor* finds nobody.
- **TWS8** (and whoever changes that restore function next): start from the newest body (3818), under a number above 3818.
- **TWS6**: finds `onConsent`, `onVisitsFolded`, `stage`, `skipped`. "Only statistics" from a page whose version is no longer shown gets 400; changing that means `onConsent` runs with an unchecked page.
- **TWS10/TWS2/whoever writes outcomes, and T12I**: T12I calls `eraseSitePerson` before the record is deleted (or in the same change; `sites.forget` empties what leads to the visitors), and no new outcome of that record may be written while it runs.
- **TBLK12**: converts *Website visitors* (line `client /websites/visitors` in blocks-first-allow.json).
- **packages/blocks, ui, templates/crm**: `RecordPicker` and the forget question show a record's name alone, and the CRM template has no page for a lead; `Table` of `@erp/ui` (TWS3-F2).
- **Websites screens**: `sites.get` gives `stoppedCode`, which only staff have words for; `common:websites.rate_limited` is not quite right after 30 approvals or withdrawals in an hour; figures by "the last N days" of the server (TWS3-F3).
- **Chain A (packages/jobs)**: TWS3-F1, visits later than 5 s (2 bulk jobs a process, 10 s tick, queued one by one), or another target; every worker asks `among` before one claims the tick; a killed worker's jobs wait until they expire.
- **The owner's own website on its own domain asks everybody** until 12.TWS3-2 is done.
- **Open for the owner**: 12.TWS3-1 (texts, countries, legal ground where nobody is asked, the browser signal).
- **Contract**: clause 5.1 of docs/contracts/tenancy.md (TWS3-F4): needs a step whose plan allows docs/contracts, a CONTRACT line and its own reviewer.
- **Tools and builds**: a whole KWS9 has little time to spare with six endpoints in part (d), and its reading in kpi.json was main's, without ours; KWS12 starts before 12:00 UTC and a run whose own process dies leaves workers and database; the browser suite is at its 2,400 s limit (S14); sites-visits.test.ts takes 50 to 95 s; who adds a free country also adds it to kws11-law.ts; who rewrites a place with a planted fault writes the fault anew; `packages/server-admin/test/lifecycle/archive.test.ts` is red in the last hours of a month.
- **Low, left open by decision** (see the named review reports): consent answers (S05, S06, S08, S11, S14), figures (S12), `referrer_host` and the sentence on `/_s/c` without script (S17).
- **TWS3B**: autobuild/specs/TWS3B/ (S20, S21), waits for TWS3 and TADI in main.

## Deploy line

Deploy: tenant migrations 3818 and 4520 to 4525, additive, before the new build; no platform migration; the worker runs the new build (three new jobs); `CLIENT_COUNTRY_HEADER` only off Vercel; `pnpm seed:platform` for the feature key `sites.tracking`, which stays off until the chain session says otherwise; no new secret (`SITES_SIGNING_KEY` as before).

## Not proved from the code / judgement calls

- Nothing was run on a server or database. "Within about 90 seconds" for the switch and "within a minute" for the own-domain setting come from the cache times, not from a measurement.
- "No platform migration": read from the platform folder (no file names TWS3), not from a diff against main.
- TWS3-F5: weighed low because a `POST` checks `Origin` against the host it arrived on, so a plain proxy that only rewrites `Host` would store nothing. Read, not tried. 12.TWS3-2 still says such visitors "are not asked", which holds for `/_s/where`.
- The privacy text, 12.TWS3-1 point 3: taken from `legal.visits.what`/`unasked` and the S03 review.
- docs/THREAT_MODEL.md, "Consent and visits on websites" (written by S17), says in "What remains" with numbers how refusals can be flooded; the repository is public. Not touched; decide whether to shorten it.
- Whether main has TADI by now was not looked up (no fetch); the local origin/main has no packages/server/src/origins.
