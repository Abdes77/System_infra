# Plan review of track TOBS

## Planner's notes (9 December 2026)

**Outline.** The spec outlines two steps (TOBS01 the envelope; TOBS02 "one reporter",
acceptance and documents). The plan keeps TOBS01 as outlined and splits the rest into four:

- TOBS02 (job runner and worker stray errors) and TOBS03 (admin API and cron routes): reading
  the code showed that QOBS.3 is not just a confirmation. The admin API defaults to a console
  line only, the client cron route only logs, and the job runs and workers never report;
  `@erp/jobs` cannot import `@erp/server`, so the reporter goes in through `configureJobs`.
  They are two packages with separate tests, so a failure stays local.
- TOBS04 (acceptance) and TOBS05 (documents) are separate and in that order, as the track's
  instructions ask.

**Decisions made in the plan** (the builders write them into `docs/DECISIONS.md`):

- `extra.stack` is no longer sent (TOBS01). The raw stack starts with the message, which job
  reports withhold, and QOBS.1 says an unparsable line is never sent raw. The last assertion of
  `F-12-scrub.test.ts` therefore checks the parsed frame and no longer the raw line. It still
  proves that what is not secret stays.
- Frames of Node's internals (`node:`) are not `in_app`, like those in `node_modules`.
- Background reports (jobs, stray worker errors, cron drains and sweep jobs) carry the error's
  name and frames and a message the code writes (`job <name> failed (<code>): <withheld>`),
  never the error's own text and never the tenant id (`withholdJobMessage`, T02A attack 5).
- A job is reported on its last attempt only. The report is not awaited, so a slow Sentry
  cannot hold a job past its expiry. The worker's own pass errors (they repeat every second
  during an outage) and expired jobs (they have no error object) are not reported.

**Rules of this run.**

- No step runs on Fable, none on `max`: four steps on sonnet at medium and one (TOBS02) at
  high, with reviews on opus at high (TOBS01 to TOBS03) and at medium (TOBS05). No review
  is owed to Fable (`autobuild/FABLE_OWED.md` gets no line from this plan).
- Tenant isolation, sign-in and permissions are not changed. The admin API's gate, session and
  roles stay as they are; only what happens to an unanswered error changes. The job runner
  gains a report call after its decision, outside the tenant read. So no independent review
  under `docs/REQUIREMENTS.md` section 12 is needed. The opus reviews still read every
  report path for a leak to the third party.
- No frozen contract file changes. The frozen paths are listed under `protect` in every step,
  so no record line in `docs/DECISIONS.md` is due.
- No migration, no new UI, no new feature key or procedure.
- Rule 14 (existing code first) applies to TOBS01's stack parser. No `@sentry/*` dependency:
  an always-run check refuses it, and another refuses a DSN in the tree.

**Validator warnings, answered.**

- "TOBS01 and TOBS02: brief is over 140 lines": both briefs fix every field and case so that
  sonnet makes no decision. Each is one package and one risk class: TOBS01 is the envelope and
  its tests, TOBS02 is the runner and its two registrations. Splitting off the tests would only
  move the same specification into a second brief.
- "No step of kind harden": the track's only security question is what leaves for Sentry. That
  is covered by the scrubbing and leak tests (F-12, `leak.test.ts`, the planted values in the
  new tests) and by the opus reviews of TOBS01 to TOBS03. A whole-system pass is out of scope
  for this small track.
- "The last step should be kind accept": the track's instructions put the refresh of the
  documents after the acceptance run. TOBS05 changes documents only (code protected, verify and
  its own checks still run). TOBS04 marks it `not run yet` in the build report.
