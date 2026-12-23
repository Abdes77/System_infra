# TADSS23 · The watchdog: pausing and going on

- Mark: needs TADK and TADH. Exactly: `watchSpend`, `guardChanges` of `@erp/ads`; the feature key for job and schedule. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1175, Q41.1176, Q41.1177, Q41.1180. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1175
  Q41.1176 Q41.1177 Q41.1180`

## Outcome

Accounts are looked at as often as their spending asks for, and paused before a limit is passed, also when no figures arrive; a
safety pause ends by itself when its cause has ended, one campaign after another, and never flaps.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 265 to 286
- packages/ads/src/watch.ts (contract)
- packages/server/src/advertising/sync/{figures,structure}.ts, limits/guard-input.ts, changes/stop.ts, jobs.ts
- packages/jobs/src/registry.ts (`due`)

## Owns

- packages/server/src/advertising/limits/share.ts (the one line)
- packages/server/src/advertising/watch/{job,act,resume}.ts, jobs.ts
- packages/server/test/advertising/watch/{job,act,resume}.test.ts
- packages/server/test/isolation-jobs/advertising-tads.ts: this job

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Job `advertising.watch` with a schedule every 60 s, `dueLimit: 1000` (a stop for all reaches 1,000 tenants a minute; an ordinary
  minute names only who is due), and `due: (limit, databaseId) => platformApi().ads_due_tenants('watch', limit, databaseId,
  adsNow())`; the schedules of `figures`, `structure` and `end_days` get theirs here too.
- Order of a run: `ads_due_begin` before anything is read, stops of platform and everything first (write this tenant's pauses), then
  figures, structure when older than 6 hours, input, `watchSpend`, act, `next_watch_at`, `ads_due_done` with `nextCheckMinutes` (not
  `ads_due_put`: put wakes, begin takes, done moves later). The input is built with the row lock on `ads_settings` held.
- A reading that fails: `watchSpend` runs with the old `figuresReadAt`, so `blind` comes by the clock.
- `total` pauses all accounts, `funds` all managed ones, in one transaction through `stopIn`. Nobody is paused because a month
  turns.
- **At LinkedIn "days times the daily budget" is no limit** and at TikTok the account's own figure counts: both come from the input;
  no shortcut here.
- `near`: event `advertising.limit.near { accountId }`, once a month and limit.
- `watch/resume.ts`: Q41.1177 as a table cause → who may end it. Each start is a change with basis `runner`, judged by the claim;
  refused with `total_cap` in two months it waits as `month_turn`. At most one start by itself per account in 6 hours;
  `changed_outside` and a stop by staff never by itself; `stopped`: TADSS19c. A campaign without an end day ahead gets one first.
- **`budgetShareChanged` (TADSS12a) gets its second half here**: after its commit the judging part of a run for that tenant (input,
  `watchSpend`, act), in a transaction of its own, on the figures that are stored and with no request to a platform. The wake it
  already sends brings the full run. A failure of this part is logged and never undoes the split.

## Done when

- each verdict on the simulated platform with the truth compared after the pause
- a dead platform for 25 hours: `blind`; a dead job for 10 days: no month passes its limit
- interval 180, 60, 15; made due by a lower limit and a person's change
- a share of lead finding that rises over what is left: the accounts are paused in the same call, without a request to a platform;
  two watch jobs of one tenant at once; a raise recorded while the input is built
- over a simulated day a calm tenant is watched 8 times, not 144; a wake-up during a run is not lost, also when the send of its
  claim is dropped because the run still goes on
- 40 tenants due at once (its own database): 40 jobs, no walk over all tenants
- each cause ends as the table says over 40 days on the set clock; a limit that fits two of three campaigns: two start; at most 4
  starts of one account in a day
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch/job.test.ts
  packages/server/test/advertising/watch/act.test.ts packages/server/test/advertising/watch/resume.test.ts` passes, and so do the
  other commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS23` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS23` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Breaker (TADSS24a).

## Review

By an agent that did not see the work, on Opus at high effort. Hide spending from it; then make it flap. A reviewer does not run the
full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS23 | second look at the watchdog and starting again after a safety pause (money path), also after a changed share of lead finding (independent review done on Opus at high) | `git log --oneline --grep '^TADSS23'` |
```
