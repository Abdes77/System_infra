# TADSS27 · Published events, notifications, texts

- Mark: needs TADK and TADH. Exactly: the feature key `advertising.core` (a notification kind names one). Read what TADSS01 wrote in
  docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1181, Q41.1182. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1181 Q41.1182`

## Outcome

The people of a tenant hear in plain words when we need something, when advertising stopped and why, when a limit is near, and once
a month what it brought.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/HOWTO.md: "How to add a notification kind", "React to an event"
- packages/server/src/notifications/kinds.ts (two kinds), locales/en.json; packages/server/src/advertising/text.ts, watch/*.ts,
  core/state.ts, report/report.ts

## Owns

- packages/server/src/advertising/events.ts, notices.ts, jobs.ts
- packages/server/test/advertising/{events,notices}.test.ts
- packages/server/test/jobs/accounts.test.ts: the name of `advertising.month`
- packages/server/src/notifications/locales/en.json (added), packages/server/test/notifications/** (added rows)

## Do not change

- TADY's kinds.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Events published: the four of Q41.1181, ids and codes only (the internal `advertising.<subject>.changed` are not for others).
  TADY's three events are taken in TADSS19d; nothing here moves money.
- Kinds `advertising.needed`, `.stopped`, `.near`, `.month`, to `tenantAdmins`, each with a `dedupeKey`. A change waiting for the
  month to turn, or for an object's own limit, notifies nobody.
- The schedule of `advertising.month` runs once a day, without `due` (it would lose a day when the platform is away) and without `wakes`: a run a day is what `main`'s own daily schedules cost.
- `advertising.month` on the 2nd, only with complete figures of the month for every account, else the next day, at most until the
  9th.
- No amount in an event; amounts in the text of a notification only from the report.
- **`advertising.stopped` names the feature `core`**: `notify` creates nothing for a kind whose feature the tenant lacks, and this
  one must tell of a lost feature. Its text has the reasons `unpaid` and `feature_off`; its `dedupeKey` is the instant of the stop.
- `defineJob` names `account: 'waits'` for `advertising.month` (contract section 8; the check `job-account` refuses a job without it). Its name goes into the exact list of the jobs that wait in `packages/server/test/jobs/accounts.test.ts`.

## Done when

- the catalog has one sentence for each protection: a hard limit and our guard, our guard alone, not known (nothing starts)
- `advertising.stopped` for a lost feature reaches the admins once
- each published event carries ids and codes only
- each kind: once, not again, to admins only, text without a platform's words
- the report's month equals the notification
- `pnpm test packages/server/test/notifications` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/events.test.ts
  packages/server/test/advertising/notices.test.ts packages/server/test/notifications` passes, and so do the other commands of the
  plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS27` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Payment notices (TADY).

## Review

By an agent that did not see the work, on Opus at high effort. Read every text as the customer; look for blame, jargon and foreign
names. A reviewer does not run the full `pnpm verify` (contract section 1).
