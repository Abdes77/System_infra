# TWS3S10 · What a visit led to: the outcome, and the steps after the site

## Outcome

A visit knows what it led to first, and every outcome is counted once. What becomes of a visitor after the website (signup, first use, payment, renewal, cancelling) can be written down in the company whose website it was, by one function with a closed list, tested, and called by nobody yet.

## Read

- autobuild/SPEC.md, Q45.308 (*before TADI*), Q45.315, "Contracts" (`markVisitOutcome`, `recordSiteStep`, Locks), "Out of scope, and who does it"
- packages/db/migrations/tenant/ 4523_site_visits.sql, 4524_site_days.sql, 4525_site_steps.sql; packages/server/src/sites/outcomes.ts (the pattern: checked input, one insert, `repeated`, errors that name the field and never the value); visitor.ts; consent/ visitors.ts, back.ts; register.ts; visits/ fold.ts, days.ts, jobs.ts
- packages/server/test/sites/outcomes.test.ts, sites/visits/fold-races.test.ts; packages/server/test/isolation-jobs/sites.ts; docs/HOWTO.md, "React to an event"
- docs/design/part-43.md 10.4, the point on the owner's own site (who brings the visitor's id)

## Owns

- packages/server/src/sites/visits/ outcome.ts, steps.ts (new), jobs.ts, fold.ts (the outcome that came first); one line in sites/register.ts (`onConsentBack('steps', …)`); sites/index.ts
- packages/server/test/sites/visits/ outcome.test.ts, steps.test.ts, steps-races.test.ts (new), register.test.ts (its lists), isolation-jobs/sites.ts (one entry), packages/server/test/isolation/sites.test.ts (added cases); docs/DECISIONS.md (end)

## Interfaces

From the steps before: from S09 and its review. (1) Call `markVisitOutcome` behind `saveVisits` in `fold`, before the sums; the fold never writes `outcome`, neither the column nor the sum. (2) Ruling: when ADVERTISING alone is taken back, the mark of a click id in `counted` of the visits goes in the same change (consent/back.ts), not when S11 empties `counted`: it is made from an identifier that rested on that consent. This step owns that place too; a case before and after, and a page view folded afterwards does not bring it back. (3) Ruling: `fbclid` alone is no advertisement, for Facebook adds it to unpaid links too (packages/ads/src/landing.ts says so): without a paid `utm_medium` or another click id such a visit has the channel `link` and the platform it came from; this step owns visits/source.ts and its tests for it. Cases: `fbclid` alone, with `utm_medium=paid_social`, with `gclid`.

1. **`sites.visit-outcome`** on `site.outcome.recorded`: queue `bulk`, feature `sites.tracking`, `account: 'records'`. Once an event (`ctx.commit`): one `outcome` in `site_days` for the outcome's own day, version and page, `ref` its `via`, with or without a visitor; and, with one, `markVisitOutcome`: the outcome's kind at the visit that holds its time (from the visit's beginning to 30 minutes after its end). The first outcome of a visit stays. If the fold comes later, it calls the same function; `site_days` is counted in the job alone. An outcome taken back stays counted here; TWS13 reads the outcomes themselves.

```ts
export type SiteStepKind = 'signup' | 'first_use' | 'payment' | 'renewal' | 'cancelled';
export interface SiteStep {
  kind: SiteStepKind; sourceId: string;            // what happened, by its own id: once for each kind
  subjectId: string;                               // who signed up, a UUID the caller keeps
  at: string; amount: { minor: number; currency: string } | null;   // for payment and renewal only
  siteId?: string | null; visitorId?: string | null;                // for signup only: a TypeError with any other kind
}
```

2. **`signup`**: `siteId` null for somebody who came by no website of ours, else a site of this tenant; the visitor goes through `visitorNow` and must be of that site, else null. With a visitor it takes the newest visit at or before `at` and that visit's version. One signup a subject; a second with another source is `repeated`.
3. **Every later step** reads the subject's signup without a lock, passes the visitor found there through `visitorNow`, reads the signup again, and copies site, visitor, visit and version as they are then. No signup yet: `{ state: 'signup_missing', id: null }`, nothing written: "try again later", said in the function's comment, for a caller that ends there would lose a payment. The steps may come in any order of time.
4. Event `site.step.recorded { id }`; the audit row is the caller's. The visit gets the kind as its `outcome` when it has none, so it is kept 400 days.
5. Taken back: visitor and visit emptied for `all`; nothing for advertising alone. Subject, kind, time and amount stay: they are the owner's own business. The file's head says who is to call it and that it lies in tenant one, never in the company that signed up.
6. Every writer takes the locks in the one order: visitor, outcome or step, visit, sums.

## Done when

- `pnpm test packages/server/test/sites packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/jobs` passes. outcome.test.ts: before, after and during the fold, with and without a visitor, the event delivered twice, a killed job. steps.test.ts: each kind; twice the same, at once too; a payment before the signup, tried again after it: recorded once; a signup without a site and its payments; a visitor of another site and of another company; every wrong member named without its value. steps-races.test.ts, retry off: consent taken back before, during and after a signup **and a payment**, the fold beside both; no deadlock, nothing left of the visitor.
- The search of S06 over every table covers `site_steps` without a change.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass. The report repeats, under "For the chain session:", the two points of "Out of scope" on TWS15 and TWS13 word for word.

## Lines for docs/DECISIONS.md

- order 1272 (4): signup, first use, payment, renewal and cancelling get a table and one function here; TWS15 calls it, TWS13 shows it. They lie in the owner's own company, beside the visit they came from.
- a step whose signup is not there yet is refused with a word of its own, and every signup is recorded, with or without a website: so no payment can be lost without anybody noticing.

## For the reviewer

You did not see the work and try to break it. Write a step into the wrong company. Tie a stranger's visitor to a signup. Count a payment or an outcome twice, or lose one because of the order. Find a trace of a visitor in a step that was written while the visitor said no.

## Out of scope

Calling `recordSiteStep`, showing it, reading the token of the link; the cleaning (S11).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S10: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S09 TWS3S10 TWS3S11`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
