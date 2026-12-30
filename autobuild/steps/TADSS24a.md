# TADSS24a · Breaker, alert rules, the sweep

- Mark: needs TADK and TADH. Exactly: `packages/server-admin/src/fleet/ads-rules.ts` and `platform.ads_alarms` of TADH. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1137, Q41.1180, Q41.1183. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1137 Q41.1180
  Q41.1183`

## Outcome

Failures that pile up stop raising everywhere, staff are alarmed, and a lost job or hint costs 30 minutes at most.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A, points 3 and 4
- packages/server/src/advertising/changes/{apply-job,journal,decide}.ts, watch/act.ts, core/alarm.ts, jobs.ts
- packages/server-admin/src/fleet/{ads-rules,alert-rules}.ts, src/fleet/locales/en.json; docs/HOWTO.md, "Add an alert rule"

## Owns

- packages/server/src/advertising/watch/{breaker,sweep}.ts, jobs.ts
- packages/server/test/advertising/watch/{breaker,sweep}.test.ts
- packages/server-admin/src/fleet/ads-money-rules.ts, one line in alert-rules.ts, texts in fleet/locales/en.json,
  test/fleet/ads-money-rules.test.ts

## Do not change

- `ads-rules.ts` (TADH).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `noteFailure` for a change that ends `failed` for a class other than `rate`, `quota`, `auth`, `policy`; **a limit of one object
  and `month_turn` are no failures**. More than 7 of one tenant stop that tenant's raises at that platform for 60 minutes, read from
  its journal by the claim.
- A managed account over `peakOf(limit row, month)` (TADSS12a; never the column itself), the month being the account's own:
  `ads_breaker_open(platform, tenant, 'over_limit', now)`, alarm `over_limit`. A connected one only when all its active campaigns of
  the month were ours.
- `advertising.sweep` every 30 minutes, without `due`: rows `sending` for 2 minutes, `ready` without a job, `next_watch_at` and
  `next_at` in the past, proposals of 14 days, `ads_due` rows missing. **The kinds of `ads_due` it looks after stand in one list
  with the condition of each** (`watch`, `figures`, `structure`, `end_days`; a row missing, or more than 2 hours late, is put due
  now); TADA adds `plan`.
- Alert rules for `pause_failed`, `over_limit`, `breaker`, `created_twice`, `feature_off_running` on the counts of today and
  yesterday, in the form of `ADS_WRONG_ACCOUNT_RULE`.
- **Never counted**, because nothing was sent or a person is needed (`autobuild/steps/TADS-part-a.md`, A, `ErrorVerdict` and point
  4): `not_confirmed` before a start, the verdicts `plan_limit` and `person`, and our own refusals (`AdsRefusal`). They would else
  stop every tenant at that platform.
- The sweep never cancels a cap that is under way, however old (`isCapUnderWay`, TADSS15a).
- `advertising.sweep` stays with `advertising.core`: with `core` it would be one job for every workspace every 30 minutes, because
  it has no `due`. What it repairs for a workspace without the feature, a safety change without a job, the watch repairs (TADSS23).

**Replan of 25 December 2026** (it wins over the lines above):

- The kind of reading `country` (TADSS22d) needs no line in the sweep: its day is asked again by the figures run.
- **`advertising.sweep` runs in every billing stage** (contract section 8). `registerSweep(name, run: (db: TenantDb, now: string) => Promise<void>)`: a line of a later track (TADM), after ours, each caught by itself; a name twice throws. A sweep closes, repairs or makes due; it never raises.
- `defineJob` names `account: 'records'` for `advertising.sweep` (contract section 8; the check `job-account` refuses a job without it).

**Replan of 29 December 2026, after the merge of `main`** (it wins over the lines above):

- The schedule of the sweep has `wakes: advertisingLive` (TADSS23; contract section 8), else it would wake the dedicated database of every workspace with the key 48 times a day. In `off` a sweep may be late by an hour: nothing can spend there. A case: it does not wake the database of a workspace in `off`.
- `ads-money-rules.ts` also gets the rule for a deletion that waits for advertising (TADSS24b writes `waitingFor: 'advertising'` with `waitingSince` into the progress of the operation, as `deletion_refunds` reads it for refunds): a warning after 30 days, and what staff do. TADSS24b proves it with a real deletion.

**From the real code of TADY (30 December 2026)** (it wins over the lines above; contract section 17):

- `platform.ads_alarms` has rows of TADY under the platform `stripe`, with alert rules of their own (`ads_funds_alarm`, `ads_funds_stranger`). Every rule and count here names its own codes and leaves `stripe` out; a row there may name the nil id instead of a tenant.

## Done when

- rows of TADY's six codes open none of our rules, and ours open none of TADY's
- 30 failures of each of those kinds from 5 tenants open nothing
- a limit lowered from 500 to 100 on the 10th with 300 spent opens nothing
- each thing the sweep repairs, planted
- the rule of a deletion that waits, on a planted operation of 29 and of 31 days; one that waits for refunds does not open it
- each rule opens and closes; texts say what staff do
- `pnpm test packages/server-admin/test/fleet` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/watch/breaker.test.ts
  packages/server/test/advertising/watch/sweep.test.ts packages/server-admin/test/fleet/ads-money-rules.test.ts` passes, and so do
  the other commands of the plan for this step: `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS24a` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Closing the breaker by procedure (TADO).

## Review

By an agent that did not see the work, on Fable at high effort. As one hostile tenant, stop the others. A reviewer does not run the
full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the breaker and the sweep (money path, isolation). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS24a | second look at the breaker and the sweep (money path, isolation) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS24a'` |
```
